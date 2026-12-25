import { createHash } from "node:crypto";
import sharp from "sharp";
import {
  hasCover,
  readCover,
  readRender,
  writeCover,
  writeRender,
  type CoverSource,
} from "./cover-cache.ts";

/**
 * The cover chain, in one place so both cover routes resolve the same way.
 *
 * The order is fixed:
 *
 *   1. the seller's own cover, which is a stored URL on the listing and never reaches these routes;
 *   2. Open Library by ISBN;
 *   3. Google Books by ISBN, which is much better than Open Library for Arabic titles;
 *   4. for a listing with no ISBN, Open Library by title and author;
 *   5. Google Books by title and author;
 *   6. nothing, and the card draws the condition-derived plate it already has.
 *
 * Four rules keep this honest:
 *
 *   - One book, one cover. The chain stops at the first source that has the book, and it does not
 *     move on when a source fails to answer. A timeout is not "Open Library does not have this";
 *     treating it as one is how the same ISBN showed Open Library's cover on one page view and
 *     Google Books' cover (a different picture of the same book) on the next. A failure now ends
 *     the chain with no answer, and nothing is remembered, so the next request asks the same first
 *     source again and lands on the same cover.
 *   - A miss is remembered only when an upstream actually said so: 404/410 from Open Library, or a
 *     Google Books answer whose volumes are all for other ISBNs. A timeout, a reset connection or a
 *     429 is not an answer and is never written to the cache.
 *   - Answers live on disk, not in process memory (see `@/lib/cover-cache`): a restart, a dev
 *     reload or a second instance finds the same cover instead of re-resolving the catalogue.
 *   - A title search may only return a cover for the book that was asked for, and only for a
 *     listing that has no ISBN at all. A loose match is a wrong cover on someone's listing, which
 *     is worse than the plate that prints the right title.
 *
 * Google Books is asked anonymously, which means a per-IP daily quota. When that quota is spent it
 * answers 429 to everything, so it is skipped for an hour rather than spending a page's worth of
 * timeouts on it. Open Library is the source that actually carries the Arabic catalogue.
 */

/** 30 days: a resolved cover is a fact about a printed book and does not change. */
export const CACHE_SECONDS = 60 * 60 * 24 * 30;
/** An hour: a cover that appears upstream should not wait a month, and a miss is cheap to redo. */
export const MISS_SECONDS = 60 * 60;
/**
 * How long a failed lookup is remembered in memory only. A page that asks for the same book twice
 * should not pay two timeouts, but the failure must not outlive the page that saw it.
 */
const FAILURE_HOLD_MS = 15_000;

const MAX_FAILURES = 500;
/**
 * Per upstream. A slow or broken source is a miss, never a held-up page. Five seconds, because the
 * measured tail on Open Library's cover service is over four: at two and a half, roughly one lookup
 * in twelve was being cut off and answered with a different source's picture.
 */
const UPSTREAM_TIMEOUT_MS = 5000;
/** Hard cap on a single downloaded cover image (bytes) to bound memory and bandwidth. */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** Hard cap on a single JSON metadata response from Open Library or Google Books (bytes). */
const MAX_JSON_BYTES = 1024 * 1024;
/** Maximum manual redirect hops allowed for cover image fetches after host validation. */
const MAX_REDIRECTS = 3;
/** Allowed raster image content-types from cover upstreams (rejects HTML, JSON, SVG, etc.). */
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"]);
/** Allowed exact or subdomain suffixes for outbound cover/API hosts (blocks SSRF/metadata IPs). */
const ALLOWED_UPSTREAM_HOSTS = new Set([
  "covers.openlibrary.org",
  "openlibrary.org",
  "www.googleapis.com",
  "books.google.com",
  "books.googleusercontent.com",
  "archive.org",
]);
/** Whether a cover may be fetched from this address at all: the same allow-list the chain uses. */
export function isAllowedCoverUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return false;
    return ALLOWED_UPSTREAM_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Anything smaller than this is a placeholder or a 1x1 pixel, not a cover. */
const MIN_SIDE = 60;
/** How long Google Books is left alone after it says the anonymous quota is spent. */
const QUOTA_COOLDOWN_MS = 60 * 60 * 1000;

/**
 * The three sizes the site asks for. Each one is the width it is drawn at, times two for a retina
 * screen: a 96px row thumbnail is 160, a card is 200, and the detail page's cover is drawn at 264
 * and gets the largest rendering the upstream has. Serving a 1200px image into a 300px card was
 * most of a browse page's weight.
 */
export const SIZES = {
  S: { width: 160, quality: 60 },
  // A grid card is drawn between 170 and 265 CSS px wide, so 200 was a soft image even on a plain
  // screen and worse on a phone: 400 is the width a card asks for now, and the upstream is asked
  // for a smaller image than the large master it used to download for every card.
  M: { width: 400, quality: 68 },
  L: { width: 640, quality: 72 },
} as const;

/**
 * Which upstream rendering a size needs. `small` is the thumbnail a row or a card draws; `large` is
 * the detail page's cover, the only one that needs the biggest image an upstream has.
 *
 * It is part of the cache key, because the bytes differ: without it a card's small image would be
 * served to the detail page, which would then show a 180px cover at 264px.
 */
type Upstream = "small" | "large";

function upstreamOf(size: SizeKey): Upstream {
  // A row draws 96 CSS px, so Open Library's 180px medium is already twice what it needs. A card
  // draws 265, and its own render is 400, so it needs the largest image the source has: asking the
  // medium there was the same size as before, which is not what a 400px card is for.
  return size === "S" ? "small" : "large";
}

export type SizeKey = keyof typeof SIZES;

export type { CoverSource };

export type Cover = { bytes: Buffer; source: CoverSource };

/** What the chain decided, whether that decision is a fact or a failure, and whether it was remembered. */
export type CoverAnswer = { cover: Cover | null; definite: boolean; cached?: boolean };

/**
 * What one upstream said. The difference between the last two is the whole point: a book with no
 * cover upstream is a fact worth remembering, while a timeout or a spent quota is not an answer.
 */
type Attempt =
  | { kind: "cover"; bytes: Buffer }
  | { kind: "none" }
  /** The source was not asked at all, because it is known to be refusing everyone right now. */
  | { kind: "silent" }
  | { kind: "unknown" };

const pending = new Map<string, Promise<CoverAnswer>>();
/** Failed lookups, in memory only, so one page view does not pay for the same timeout twice. */
const failedUntil = new Map<string, number>();
let googleQuotaSpentUntil = 0;

export function sizeOf(value: string | null | undefined): SizeKey {
  return value === "S" ? "S" : value === "M" ? "M" : "L";
}

/** A real image, not the 1x1 placeholder Open Library answers with for some ISBNs. */
function looksLikeImage(bytes: Buffer): boolean {
  if (bytes.byteLength < 1200) return false;
  // JPEG, PNG, WebP or GIF magic numbers.
  return (
    (bytes[0] === 0xff && bytes[1] === 0xd8) ||
    (bytes[0] === 0x89 && bytes[1] === 0x50) ||
    (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) ||
    (bytes[0] === 0x47 && bytes[1] === 0x49)
  );
}

/** A decodable image with a real cover's proportions, so a tiny placeholder is not a hit. */
async function isUsableImage(bytes: Buffer): Promise<boolean> {
  if (!looksLikeImage(bytes)) return false;
  try {
    const meta = await sharp(bytes).metadata();
    return (meta.width ?? 0) >= MIN_SIDE && (meta.height ?? 0) >= MIN_SIDE;
  } catch {
    return false;
  }
}

function isAllowedUpstreamUrl(rawUrl: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (
    !ALLOWED_UPSTREAM_HOSTS.has(host) &&
    !host.endsWith(".archive.org")
  ) {
    return null;
  }
  return parsed;
}

function isAllowedImageContentType(header: string | null): boolean {
  if (!header) return false;
  const mediaType = header.split(";")[0]?.trim().toLowerCase() ?? "";
  return ALLOWED_IMAGE_TYPES.has(mediaType);
}

function isJsonContentType(header: string | null): boolean {
  if (!header) return false;
  const mediaType = header.split(";")[0]?.trim().toLowerCase() ?? "";
  return mediaType === "application/json" || mediaType.endsWith("+json");
}

async function readBodyWithLimit(response: Response, maxBytes: number): Promise<Buffer | null> {
  const contentLength = response.headers.get("content-length");
  if (contentLength) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
  }
  if (!response.body) return Buffer.alloc(0);

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

function isValidIsbn(isbn: string): boolean {
  if (/^[0-9]{13}$/.test(isbn)) {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += Number(isbn[i]) * (i % 2 === 0 ? 1 : 3);
    return (10 - (sum % 10)) % 10 === Number(isbn[12]);
  }
  if (/^[0-9]{9}[0-9X]$/.test(isbn)) {
    let sum = 0;
    for (let i = 0; i < 10; i++) {
      sum += (isbn[i] === "X" ? 10 : Number(isbn[i])) * (10 - i);
    }
    return sum % 11 === 0;
  }
  return false;
}

async function fetchImage(url: string): Promise<Attempt> {
  try {
    let current = isAllowedUpstreamUrl(url);
    if (!current) return { kind: "none" };

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await fetch(current.toString(), {
        next: { revalidate: CACHE_SECONDS },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: "manual",
        headers: { accept: "image/jpeg,image/png,image/webp,image/gif" },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel().catch(() => undefined);
        if (!location || hop === MAX_REDIRECTS) return { kind: "none" };
        const nextUrl = isAllowedUpstreamUrl(new URL(location, current).toString());
        if (!nextUrl) return { kind: "none" };
        current = nextUrl;
        continue;
      }

      if (response.status === 404 || response.status === 410) return { kind: "none" };
      if (!response.ok) return { kind: "unknown" };
      if (!isAllowedImageContentType(response.headers.get("content-type"))) {
        await response.body?.cancel().catch(() => undefined);
        return { kind: "none" };
      }

      const bytes = await readBodyWithLimit(response, MAX_IMAGE_BYTES);
      if (!bytes) return { kind: "none" };
      return (await isUsableImage(bytes)) ? { kind: "cover", bytes } : { kind: "none" };
    }
    return { kind: "none" };
  } catch {
    // A timeout, a reset connection or a DNS blip: the book may well have a cover.
    return { kind: "unknown" };
  }
}

function googleBooksAllowed(): boolean {
  return Date.now() >= googleQuotaSpentUntil;
}

function noteGoogleStatus(status: number) {
  // 429 is the anonymous daily quota; 403 is what it looks like once Google throttles an address.
  if (status !== 429 && status !== 403) return;

  // Said once, when it starts, rather than on every lookup: this is a dependency running out, and
  // the site carries on without it. Silence would make it look like Google has no covers for
  // Arabic books, which is a different and wrong conclusion.
  const alreadySpent = !googleBooksAllowed();
  googleQuotaSpentUntil = Date.now() + QUOTA_COOLDOWN_MS;
  if (!alreadySpent) {
    console.warn(
      `[covers] Google Books answered ${status}: its anonymous quota is spent. Covers come from ` +
        `Open Library alone for the next hour; a miss from Open Library still counts as a miss.`,
    );
  }
}

interface Source {
  source: CoverSource;
  run: () => Promise<Attempt>;
}

/**
 * The first source with a cover wins, and the chain stops there. A source that failed to answer
 * ends the chain with no answer rather than handing the book to the next source: that substitution
 * is what put two different pictures on one ISBN.
 */
export async function firstCover(sources: Source[]): Promise<CoverAnswer> {
  let asked = 0;
  for (const source of sources) {
    const attempt = await source.run();
    if (attempt.kind === "cover") {
      return { cover: { bytes: attempt.bytes, source: source.source }, definite: true };
    }
    if (attempt.kind === "unknown") return { cover: null, definite: false };
    // A source that refused to be asked is not a source that said no: it cannot make the answer a
    // fact, and it cannot take away the fact another source gave.
    if (attempt.kind === "none") asked++;
  }
  return { cover: null, definite: asked > 0 };
}

/** Runs one lookup per key, sharing an in-flight request and remembering the answer on disk. */
async function resolve(key: string, sources: () => Source[]): Promise<CoverAnswer> {
  const stored = await readCover(key);
  if (stored) {
    return {
      cover: stored.bytes ? { bytes: stored.bytes, source: stored.source ?? "open-library" } : null,
      definite: true,
      cached: true,
    };
  }

  const held = failedUntil.get(key);
  if (held !== undefined && held > Date.now()) return { cover: null, definite: false };

  const inFlight = pending.get(key);
  if (inFlight) return inFlight;

  const work = firstCover(sources())
    .catch((): CoverAnswer => ({ cover: null, definite: false }))
    .then(async (answer) => {
      if (answer.definite) {
        await writeCover({
          key,
          source: answer.cover?.source ?? null,
          expiresAt: Date.now() + (answer.cover ? CACHE_SECONDS : MISS_SECONDS) * 1000,
          bytes: answer.cover?.bytes ?? null,
        });
        failedUntil.delete(key);
      } else {
        if (failedUntil.size >= MAX_FAILURES) failedUntil.clear();
        failedUntil.set(key, Date.now() + FAILURE_HOLD_MS);
      }
      pending.delete(key);
      return answer;
    });

  pending.set(key, work);
  return work;
}

async function fromOpenLibraryIsbn(isbn: string, size: SizeKey): Promise<Attempt> {
  if (!isValidIsbn(isbn)) return { kind: "none" };
  const at = (letter: string) =>
    `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(isbn)}-${letter}.jpg?default=false`;
  // The same cover at another resolution is still the same cover, so asking small first and large
  // second cannot put a different book's picture on the listing. A card asks for -M; the detail
  // page, which draws 264px, asks for -L.
  const [first, second] = upstreamOf(size) === "small" ? ["M", "L"] : ["L", "M"];
  const small = await fetchImage(at(first));
  if (small.kind !== "none") return small;
  return fetchImage(at(second));
}

interface GoogleVolume {
  volumeInfo?: {
    title?: string;
    authors?: string[];
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
    industryIdentifiers?: { type: string; identifier: string }[];
  };
}

/**
 * The same image over https, at the zoom the page needs. Google's own thumbnail is a small one; a
 * card asks for that rather than for the largest rendering, and only the detail page asks for
 * zoom=0, which is the biggest picture Google will give.
 */
function sizedThumbnail(thumbnail: string, size: SizeKey): string {
  return thumbnail
    .replace(/^http:\/\//i, "https://")
    .replace(/&zoom=\d/, upstreamOf(size) === "small" ? "&zoom=1" : "&zoom=0")
    .replace(/&edge=curl/, "");
}

async function googleVolumes(
  query: string,
  size: SizeKey,
): Promise<{ items: GoogleVolume[] | null; failed: boolean; skipped: boolean }> {
  // A spent quota is not this book's answer. Saying so lets the other source's "no cover" stand,
  // and a miss that is a fact is one the browser and the disk are allowed to remember.
  if (!googleBooksAllowed()) return { items: null, failed: false, skipped: true };
  try {
    // The key is the difference between a cover and a plate: without it Google answers 429 from
    // this host's address, the quota guard stands down, and every title search falls through to
    // Open Library, which has no cover for most Egyptian editions. It is the same key the lookup
    // route uses, and it is absent in development, where the anonymous call is enough to develop
    // against.
    const key = process.env.GOOGLE_BOOKS_API_KEY;
    const query_ = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=5&country=US${key ? `&key=${key}` : ""}`;
    const response = await fetch(
      query_,
      {
        next: { revalidate: CACHE_SECONDS },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: "manual",
      },
    );
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      return { items: null, failed: true, skipped: false };
    }
    if (!response.ok) {
      noteGoogleStatus(response.status);
      // A spent quota or a throttled address is the same thing: Google is not answering anyone for
      // the next hour, so this book's "no cover" from the other source stands.
      const refusing = response.status === 429 || response.status === 403;
      return { items: null, failed: !refusing, skipped: refusing };
    }
    if (!isJsonContentType(response.headers.get("content-type"))) {
      await response.body?.cancel().catch(() => undefined);
      return { items: null, failed: true, skipped: false };
    }
    const raw = await readBodyWithLimit(response, MAX_JSON_BYTES);
    if (!raw) return { items: null, failed: true, skipped: false };
    const body = JSON.parse(raw.toString("utf8")) as { items?: GoogleVolume[] };
    return { items: body.items ?? [], failed: false, skipped: false };
  } catch {
    return { items: null, failed: true, skipped: false };
  }
}

async function fromGoogleBooksIsbn(isbn: string, size: SizeKey): Promise<Attempt> {
  if (!isValidIsbn(isbn)) return { kind: "none" };
  const { items, failed, skipped } = await googleVolumes(`isbn:${isbn}`, size);
  if (!items) return skipped ? { kind: "silent" } : failed ? { kind: "unknown" } : { kind: "none" };

  for (const item of items) {
    const info = item.volumeInfo;
    if (!info) continue;

    // Google sometimes answers with another edition, and a volume that names no ISBN at all cannot
    // be shown to be the book that was asked for. Both are somebody else's cover.
    const identifiers = (info.industryIdentifiers ?? []).map((id) =>
      id.identifier.replace(/[^0-9Xx]/g, "").toUpperCase(),
    );
    if (!identifiers.includes(isbn)) continue;

    const thumbnail = info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail;
    if (!thumbnail) continue;

    const attempt = await fetchImage(sizedThumbnail(thumbnail, size));
    if (attempt.kind === "cover") return attempt;
  }

  return { kind: "none" };
}

/** Latin and Arabic diacritics, tatweel, and everything that is not a letter or a digit. */
export function normaliseTitle(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u064b-\u0652\u0640]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();
}

const STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "of",
  "and",
  "or",
  "in",
  "on",
  "to",
  "vol",
  "volume",
  "part",
]);

/** The words that carry the title, without the articles that every edition spells differently. */
export function titleWords(value: string): string[] {
  return normaliseTitle(value)
    .split(" ")
    .filter((word) => word.length > 0 && !STOP_WORDS.has(word));
}

/** Study guides and summaries rank highly in every book search and are never the book asked for. */
const DERIVATIVE =
  /\b(summary|summaries|workbook|study guide|sparknotes|cliffsnotes|analysis|companion|quicklet|review of)\b/;

/** A subtitle separator: the marker that says the rest of the title is not the title. */
const SUBTITLE = /[:;()[\]]|\s[-–—]\s/;

const ARABIC = /[\u0600-\u06ff]/;

function scriptOf(word: string): "arabic" | "latin" {
  return ARABIC.test(word) ? "arabic" : "latin";
}

/**
 * Whether a search hit is the same book rather than a neighbour of it.
 *
 * The shorter title has to be wholly contained in the longer one, word for word, so "The Catcher in
 * the Rye" matches "The catcher in the rye" and "The Body Keeps the Score" does not match
 * "Workbook for The Body Keeps the Score". A one-word match only counts when the longer title is a
 * title with a subtitle, which is what lets "Sapiens" find "Sapiens: A Brief History of Humankind"
 * and stops "Animal" from finding "Animal Farm"; or when the words around it are the same title in
 * another script, which is how Open Library records Arabic editions ("Utopia يوتوبيا").
 */
export function titleMatches(wanted: string, candidate: string): boolean {
  const want = titleWords(wanted);
  const got = titleWords(candidate);
  if (want.length === 0 || got.length === 0) return false;

  if (DERIVATIVE.test(normaliseTitle(candidate)) && !DERIVATIVE.test(normaliseTitle(wanted))) {
    return false;
  }

  if (want.join(" ") === got.join(" ")) return true;

  const wantShorter = want.length <= got.length;
  const small = wantShorter ? want : got;
  const large = wantShorter ? got : want;
  if (!small.every((word) => large.includes(word))) return false;
  if (small.length >= 2) return true;

  if (SUBTITLE.test(wantShorter ? candidate : wanted)) return true;
  return large
    .filter((word) => word !== small[0])
    .every((word) => scriptOf(word) !== scriptOf(small[0]));
}

/**
 * An author match is any shared name word long enough to be a name, which tolerates initials.
 *
 * A listing with no author is not a match for anything. Without an author there is nothing to hold
 * a title against, and a title alone is how "The Alchemist" resolves to an omnibus of three novels:
 * a cover of the wrong book is worse than the plate, which at least prints the title the seller
 * gave.
 */
export function authorMatches(
  wanted: string | null | undefined,
  candidate: string | null | undefined,
): boolean {
  const want = titleWords(wanted ?? "");
  if (want.length === 0) return false;
  const got = titleWords(candidate ?? "");
  if (got.length === 0) return false;
  return want.some((word) => word.length > 2 && got.includes(word));
}

interface OpenLibraryDoc {
  title?: string;
  author_name?: string[];
  cover_i?: number;
}

async function fromOpenLibrarySearch(title: string, author: string | null, size: SizeKey): Promise<Attempt> {
  const term = author ? `${title} ${author}` : title;
  try {
    const response = await fetch(
      `https://openlibrary.org/search.json?q=${encodeURIComponent(term)}&limit=8&fields=title,author_name,cover_i`,
      {
        next: { revalidate: CACHE_SECONDS },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: "manual",
      },
    );
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      return { kind: "unknown" };
    }
    if (!response.ok) {
      console.warn(`[covers] Open Library answered ${response.status} for a title search.`);
      return { kind: "unknown" };
    }
    if (!isJsonContentType(response.headers.get("content-type"))) {
      await response.body?.cancel().catch(() => undefined);
      return { kind: "unknown" };
    }

    const raw = await readBodyWithLimit(response, MAX_JSON_BYTES);
    if (!raw) return { kind: "unknown" };
    const body = JSON.parse(raw.toString("utf8")) as { docs?: OpenLibraryDoc[] };
    for (const doc of body.docs ?? []) {
      if (!doc.title || !doc.cover_i) continue;
      if (!Number.isInteger(doc.cover_i) || doc.cover_i <= 0) continue;
      if (!titleMatches(title, doc.title)) continue;
      if (!authorMatches(author, doc.author_name?.[0])) continue;

      const [first, second] = upstreamOf(size) === "small" ? ["M", "L"] : ["L", "M"];
      for (const letter of [first, second]) {
        const attempt = await fetchImage(
          `https://covers.openlibrary.org/b/id/${doc.cover_i}-${letter}.jpg?default=false`,
        );
        if (attempt.kind === "cover") return attempt;
        if (attempt.kind === "unknown") return attempt;
      }
    }
    return { kind: "none" };
  } catch {
    return { kind: "unknown" };
  }
}

async function fromGoogleBooksSearch(title: string, author: string | null, size: SizeKey): Promise<Attempt> {
  const safeTitle = title.replace(/["\r\n]/g, " ").trim();
  const safeAuthor = author?.replace(/["\r\n]/g, " ").trim() || null;
  const query = safeAuthor ? `intitle:"${safeTitle}" inauthor:"${safeAuthor}"` : `intitle:"${safeTitle}"`;
  const { items, failed, skipped } = await googleVolumes(query, size);
  if (!items) return skipped ? { kind: "silent" } : failed ? { kind: "unknown" } : { kind: "none" };

  for (const item of items) {
    const info = item.volumeInfo;
    if (!info?.title) continue;
    if (!titleMatches(title, info.title)) continue;
    if (!authorMatches(author, info.authors?.[0])) continue;

    const thumbnail = info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail;
    if (!thumbnail) continue;

    const attempt = await fetchImage(sizedThumbnail(thumbnail, size));
    if (attempt.kind === "cover") return attempt;
  }

  return { kind: "none" };
}

/** Open Library by ISBN, Google Books by ISBN. */
export function resolveIsbnCover(isbn: string, size: SizeKey = "L"): Promise<CoverAnswer> {
  return resolve(isbnCacheKey(isbn, size), () => [
    { source: "open-library", run: () => fromOpenLibraryIsbn(isbn, size) },
    { source: "google-books", run: () => fromGoogleBooksIsbn(isbn, size) },
  ]);
}

/** Open Library by title and author, Google Books by title and author. */
export function resolveTitleCover(title: string, author: string | null, size: SizeKey = "L"): Promise<CoverAnswer> {
  return resolve(titleCacheKey(title, author, size), () => [
    { source: "open-library", run: () => fromOpenLibrarySearch(title, author, size) },
    { source: "google-books", run: () => fromGoogleBooksSearch(title, author, size) },
  ]);
}

async function render(cover: Cover, size: SizeKey, key: string): Promise<Buffer | null> {
  // The render is stamped with the image it came from, so a cover that changes upstream after the
  // month is up cannot be served from the previous image's rendering.
  const stamp = createHash("sha256").update(cover.bytes).digest("hex").slice(0, 8);
  const cached = await readRender(key, stamp, size);
  if (cached) return cached;

  try {
    const body = await sharp(cover.bytes)
      .resize({ width: SIZES[size].width, withoutEnlargement: true })
      .webp({ quality: SIZES[size].quality })
      .toBuffer();
    await writeRender(key, stamp, size, body);
    return body;
  } catch {
    return null;
  }
}

/** The one response both cover routes send: the rendered image, or a short-cached miss. */
export async function coverResponse(
  answer: CoverAnswer,
  size: SizeKey,
  key: string,
): Promise<Response> {
  // Which side of the cache answered, so a cache that has quietly stopped working can be seen from
  // outside with one request instead of guessed at.
  const state = answer.cached ? "hit" : "miss";
  if (!answer.cover) {
    // A miss that an upstream confirmed is worth remembering in the browser; one that comes from a
    // timeout is not, or the browser would keep the plate after a single slow second.
    return new Response("No cover", {
      status: 404,
      headers: {
        "cache-control": answer.definite ? `public, max-age=${MISS_SECONDS}` : "no-store",
        "x-cover-cache": state,
      },
    });
  }

  const body = await render(answer.cover, size, key);
  if (!body) {
    // A source that is not a decodable image is a miss, not an error the page has to handle.
    await writeCover({
      key,
      source: null,
      expiresAt: Date.now() + MISS_SECONDS * 1000,
      bytes: null,
    });
    return new Response("No cover", {
      status: 404,
      headers: { "cache-control": `public, max-age=${MISS_SECONDS}` },
    });
  }

  return new Response(new Uint8Array(body), {
    status: 200,
    headers: {
      "content-type": "image/webp",
      "cache-control": `public, max-age=${CACHE_SECONDS}, immutable`,
      "x-cover-cache": state,
    },
  });
}

export function isbnKey(isbn: string): string {
  return `isbn:${isbn}`;
}

/** The cache key of one book's cover at the size class a page asked for. */
export function isbnCacheKey(isbn: string, size: SizeKey): string {
  return `${isbnKey(isbn)}:${upstreamOf(size)}`;
}

/** The cache key of one title's cover at the size class a page asked for. */
export function titleCacheKey(title: string, author: string | null, size: SizeKey): string {
  return `${titleKey(title, author)}:${upstreamOf(size)}`;
}

export function titleKey(title: string, author: string | null): string {
  return `title:${normaliseTitle(title)}|${normaliseTitle(author ?? "")}`;
}

/** Whether this key already has an unexpired answer, so a cache hit never spends a rate-limit token. */
export function isKnown(key: string): Promise<boolean> {
  return hasCover(key);
}

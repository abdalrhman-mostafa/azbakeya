import sharp from "sharp";

/**
 * The cover chain, in one place so both cover routes resolve the same way.
 *
 * The order is fixed:
 *
 *   1. the seller's own cover, which is a stored URL on the listing and never reaches these routes;
 *   2. Open Library by ISBN;
 *   3. Google Books by ISBN, which is much better than Open Library for Arabic titles;
 *   4. for a listing with no ISBN, or one no upstream knows, Open Library by title and author;
 *   5. Google Books by title and author;
 *   6. nothing, and the card draws the condition-derived plate it already has.
 *
 * Three rules keep this honest and cheap:
 *
 *   - A title search may only return a cover for the book that was asked for. A loose match is a
 *     wrong cover on someone's listing, which is worse than the plate that prints the right title,
 *     so `titleMatches` requires the candidate to be the same title rather than a neighbouring one,
 *     and the study-guide junk that pads these results is rejected outright.
 *   - Every resolved answer is cached per key and an in-flight lookup is shared, so a page that
 *     shows the same book twice, or a hundred visitors asking for the same ISBN, costs one upstream
 *     request.
 *   - A miss is cached only when an upstream actually said "no such cover". A timeout, a reset
 *     connection or a 429 is not an answer, and remembering it as one is how a book that has a
 *     cover stays coverless for an hour after one slow second: it is retried a minute later.
 *
 * Google Books is asked anonymously, which means a per-IP daily quota. When that quota is spent it
 * answers 429 to everything, so it is skipped for an hour rather than spending a page's worth of
 * timeouts on it. Open Library is the source that actually carries the Arabic catalogue.
 */

/** 30 days: a resolved cover is a fact about a printed book and does not change. */
export const CACHE_SECONDS = 60 * 60 * 24 * 30;
/** An hour: a cover that appears upstream should not wait a month, and a miss is cheap to redo. */
export const MISS_SECONDS = 60 * 60;
/** A failed upstream call is retried soon: the next page view, not the next hour. */
const TRANSIENT_MISS_SECONDS = 60;

const MAX_ENTRIES = 400;
/** Per upstream. A slow or broken source is a miss, never a held-up page. */
const UPSTREAM_TIMEOUT_MS = 2500;
/** Anything smaller than this is a placeholder or a 1x1 pixel, not a cover. */
const MIN_SIDE = 60;
/** How long Google Books is left alone after it says the anonymous quota is spent. */
const QUOTA_COOLDOWN_MS = 60 * 60 * 1000;

export const SIZES = {
  S: { width: 320, quality: 78 },
  L: { width: 1200, quality: 80 },
} as const;

export type SizeKey = keyof typeof SIZES;

export type CoverSource = "open-library" | "google-books";
export type Cover = { bytes: Buffer; source: CoverSource };
/** `null` means the chain was asked and did not produce a cover. */
export type ResolvedCover = Cover | null;

/**
 * What one upstream said. The difference between the last two is the whole point: a book with no
 * cover upstream is a fact worth remembering, while a timeout or a spent quota is not an answer.
 */
type Attempt = { kind: "cover"; bytes: Buffer } | { kind: "none" } | { kind: "unknown" };

type Entry = { value: ResolvedCover; expiresAt: number };

const covers = new Map<string, Entry>();
const pending = new Map<string, Promise<ResolvedCover>>();
const rendered = new Map<string, { body: Buffer; type: string }>();
let googleQuotaSpentUntil = 0;

export function sizeOf(value: string | null | undefined): SizeKey {
  return value === "S" ? "S" : "L";
}

function remember<T>(map: Map<string, T>, key: string, value: T) {
  if (map.size >= MAX_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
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

async function fetchImage(url: string): Promise<Attempt> {
  try {
    const response = await fetch(url, {
      next: { revalidate: CACHE_SECONDS },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: { accept: "image/*" },
    });
    if (response.status === 404 || response.status === 410) return { kind: "none" };
    if (!response.ok) return { kind: "unknown" };

    const bytes = Buffer.from(await response.arrayBuffer());
    return (await isUsableImage(bytes)) ? { kind: "cover", bytes } : { kind: "none" };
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
  if (status === 429 || status === 403) googleQuotaSpentUntil = Date.now() + QUOTA_COOLDOWN_MS;
}

/** Runs one lookup per key, sharing an in-flight request and caching the answer by its kind. */
async function once(
  key: string,
  lookup: () => Promise<{ cover: Cover | null; definite: boolean }>,
): Promise<ResolvedCover> {
  const cached = covers.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const inFlight = pending.get(key);
  if (inFlight) return inFlight;

  const work = lookup()
    .catch(() => ({ cover: null, definite: false }))
    .then(({ cover, definite }) => {
      const seconds = cover ? CACHE_SECONDS : definite ? MISS_SECONDS : TRANSIENT_MISS_SECONDS;
      remember(covers, key, { value: cover, expiresAt: Date.now() + seconds * 1000 });
      pending.delete(key);
      return cover;
    });

  pending.set(key, work);
  return work;
}

interface Source {
  source: CoverSource;
  run: () => Promise<Attempt>;
}

/** The first source with a cover wins; a miss counts only when no source failed to answer. */
async function firstCover(sources: Source[]): Promise<{ cover: Cover | null; definite: boolean }> {
  let failed = false;
  for (const source of sources) {
    const attempt = await source.run();
    if (attempt.kind === "cover") {
      return { cover: { bytes: attempt.bytes, source: source.source }, definite: true };
    }
    if (attempt.kind === "unknown") failed = true;
  }
  return { cover: null, definite: !failed };
}

async function fromOpenLibraryIsbn(isbn: string): Promise<Attempt> {
  return fetchImage(`https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`);
}

interface GoogleVolume {
  volumeInfo?: {
    title?: string;
    authors?: string[];
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
    industryIdentifiers?: { type: string; identifier: string }[];
  };
}

/** Ask for the largest rendering of the same image, and over https. */
function largestThumbnail(thumbnail: string): string {
  return thumbnail
    .replace(/^http:\/\//i, "https://")
    .replace(/&zoom=\d/, "&zoom=0")
    .replace(/&edge=curl/, "");
}

async function googleVolumes(query: string): Promise<{ items: GoogleVolume[] | null; failed: boolean }> {
  if (!googleBooksAllowed()) return { items: null, failed: true };
  try {
    const response = await fetch(
      `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=5&country=US`,
      {
        next: { revalidate: CACHE_SECONDS },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      },
    );
    if (!response.ok) {
      noteGoogleStatus(response.status);
      return { items: null, failed: true };
    }
    const body = (await response.json()) as { items?: GoogleVolume[] };
    return { items: body.items ?? [], failed: false };
  } catch {
    return { items: null, failed: true };
  }
}

async function fromGoogleBooksIsbn(isbn: string): Promise<Attempt> {
  const { items, failed } = await googleVolumes(`isbn:${isbn}`);
  if (!items) return failed ? { kind: "unknown" } : { kind: "none" };

  for (const item of items) {
    const info = item.volumeInfo;
    if (!info) continue;

    // Google sometimes answers with another edition; only take the ISBN that was asked for.
    const identifiers = (info.industryIdentifiers ?? []).map((id) =>
      id.identifier.replace(/[^0-9Xx]/g, "").toUpperCase(),
    );
    if (identifiers.length > 0 && !identifiers.includes(isbn)) continue;

    const thumbnail = info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail;
    if (!thumbnail) continue;

    const attempt = await fetchImage(largestThumbnail(thumbnail));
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

/** An author match is any shared name word long enough to be a name, which tolerates initials. */
export function authorMatches(
  wanted: string | null | undefined,
  candidate: string | null | undefined,
): boolean {
  const want = titleWords(wanted ?? "");
  if (want.length === 0) return true;
  const got = titleWords(candidate ?? "");
  if (got.length === 0) return false;
  return want.some((word) => word.length > 2 && got.includes(word));
}

interface OpenLibraryDoc {
  title?: string;
  author_name?: string[];
  cover_i?: number;
}

async function fromOpenLibrarySearch(title: string, author: string | null): Promise<Attempt> {
  const term = author ? `${title} ${author}` : title;
  try {
    const response = await fetch(
      `https://openlibrary.org/search.json?q=${encodeURIComponent(term)}&limit=8&fields=title,author_name,cover_i`,
      {
        next: { revalidate: CACHE_SECONDS },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      },
    );
    if (!response.ok) return { kind: "unknown" };

    const body = (await response.json()) as { docs?: OpenLibraryDoc[] };
    for (const doc of body.docs ?? []) {
      if (!doc.title || !doc.cover_i) continue;
      if (!titleMatches(title, doc.title)) continue;
      if (!authorMatches(author, doc.author_name?.[0])) continue;

      const attempt = await fetchImage(
        `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg?default=false`,
      );
      if (attempt.kind === "cover") return attempt;
    }
    return { kind: "none" };
  } catch {
    return { kind: "unknown" };
  }
}

async function fromGoogleBooksSearch(title: string, author: string | null): Promise<Attempt> {
  const query = author ? `intitle:"${title}" inauthor:"${author}"` : `intitle:"${title}"`;
  const { items, failed } = await googleVolumes(query);
  if (!items) return failed ? { kind: "unknown" } : { kind: "none" };

  for (const item of items) {
    const info = item.volumeInfo;
    if (!info?.title) continue;
    if (!titleMatches(title, info.title)) continue;
    if (!authorMatches(author, info.authors?.[0])) continue;

    const thumbnail = info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail;
    if (!thumbnail) continue;

    const attempt = await fetchImage(largestThumbnail(thumbnail));
    if (attempt.kind === "cover") return attempt;
  }

  return { kind: "none" };
}

/** Open Library by ISBN, Google Books by ISBN. */
export function resolveIsbnCover(isbn: string): Promise<ResolvedCover> {
  return once(isbnKey(isbn), () =>
    firstCover([
      { source: "open-library", run: () => fromOpenLibraryIsbn(isbn) },
      { source: "google-books", run: () => fromGoogleBooksIsbn(isbn) },
    ]),
  );
}

/** Open Library by title and author, Google Books by title and author. */
export function resolveTitleCover(title: string, author: string | null): Promise<ResolvedCover> {
  return once(titleKey(title, author), () =>
    firstCover([
      { source: "open-library", run: () => fromOpenLibrarySearch(title, author) },
      { source: "google-books", run: () => fromGoogleBooksSearch(title, author) },
    ]),
  );
}

async function render(cover: Cover, size: SizeKey, key: string): Promise<Buffer | null> {
  const renderKey = `${key}-${size}`;
  const hit = rendered.get(renderKey);
  if (hit) return hit.body;

  try {
    const body = await sharp(cover.bytes)
      .resize({ width: SIZES[size].width, withoutEnlargement: true })
      .webp({ quality: SIZES[size].quality })
      .toBuffer();
    remember(rendered, renderKey, { body, type: "image/webp" });
    return body;
  } catch {
    return null;
  }
}

/** The one response both cover routes send: the rendered image, or a short-cached miss. */
export async function coverResponse(
  cover: ResolvedCover,
  size: SizeKey,
  key: string,
): Promise<Response> {
  if (!cover) {
    return new Response("No cover", {
      status: 404,
      headers: { "cache-control": `public, max-age=${MISS_SECONDS}` },
    });
  }

  const body = await render(cover, size, key);
  if (!body) {
    // A source that is not a decodable image is a miss, not an error the page has to handle.
    remember(covers, key, { value: null, expiresAt: Date.now() + MISS_SECONDS * 1000 });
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
    },
  });
}

export function isbnKey(isbn: string): string {
  return `isbn:${isbn}`;
}

export function titleKey(title: string, author: string | null): string {
  return `title:${normaliseTitle(title)}|${normaliseTitle(author ?? "")}`;
}

/** Whether this key already has an unexpired answer, so a cache hit never spends a rate-limit token. */
export function isKnown(key: string): boolean {
  const entry = covers.get(key);
  return entry !== undefined && entry.expiresAt > Date.now();
}

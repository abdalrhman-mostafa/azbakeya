import type { NextRequest } from "next/server";
import sharp from "sharp";
import { allow, tooManyRequests } from "@/lib/rate-limit";

/**
 * Cover images by ISBN.
 *
 * The order is fixed and lives here, not in each page:
 *
 *   1. the seller's own cover, which is a stored URL on the listing and never reaches this route;
 *   2. Open Library by ISBN;
 *   3. Google Books by ISBN, which is much better than Open Library for Arabic titles;
 *   4. nothing, and the card draws the condition-derived plate it already has.
 *
 * Each resolved source is cached per ISBN, so one page render never fans out to both upstreams and
 * a second request for the same book costs nothing. A miss is cached too, briefly, so an ISBN with
 * no cover anywhere stays cheap instead of retrying on every card. Both upstreams get a short
 * timeout: a slow or broken source is a miss, never a held-up page.
 *
 * The bytes are rendered once per size as WebP (the 1200px plate, and the 320px row thumbnail) and
 * served with a 30-day cache.
 */

const CACHE_SECONDS = 60 * 60 * 24 * 30;
/** A miss is retried hourly: a cover that appears upstream should not wait a month. */
const MISS_SECONDS = 60 * 60;
const MAX_ENTRIES = 400;
/** Per upstream. Two upstreams worst case is under six seconds, and only on a cold ISBN. */
const UPSTREAM_TIMEOUT_MS = 2500;

type Rendered = { body: Buffer; type: string };

/** Source image bytes per ISBN. `null` means both upstreams were asked and neither had it. */
const sources = new Map<string, Buffer | null>();
const rendered = new Map<string, Rendered>();

const SIZES = {
  S: { width: 320, quality: 78 },
  L: { width: 1200, quality: 80 },
} as const;

type SizeKey = keyof typeof SIZES;

function remember<T>(map: Map<string, T>, key: string, value: T) {
  if (map.size >= MAX_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  map.set(key, value);
}

function isIsbn13(value: string): boolean {
  if (value.length !== 13 || !/^[0-9]{13}$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(value[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10 === Number(value[12]);
}

function isIsbn10(value: string): boolean {
  if (value.length !== 10) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const digit = value[i] === "X" ? 10 : Number(value[i]);
    if (Number.isNaN(digit)) return false;
    sum += digit * (10 - i);
  }
  return sum % 11 === 0;
}

/** A real image, not the 1x1 placeholder Open Library answers 200 with for some ISBNs. */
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

async function fetchImage(url: string): Promise<Buffer | null> {
  try {
    const response = await fetch(url, {
      next: { revalidate: CACHE_SECONDS },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: { accept: "image/*" },
    });
    if (!response.ok) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    return looksLikeImage(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

async function fromOpenLibrary(isbn: string): Promise<Buffer | null> {
  return fetchImage(`https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`);
}

interface GoogleVolume {
  volumeInfo?: {
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
    industryIdentifiers?: { type: string; identifier: string }[];
  };
}

async function fromGoogleBooks(isbn: string): Promise<Buffer | null> {
  try {
    const response = await fetch(
      `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&maxResults=5&country=US`,
      {
        next: { revalidate: CACHE_SECONDS },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      },
    );
    if (!response.ok) return null;

    const body = (await response.json()) as { items?: GoogleVolume[] };

    for (const item of body.items ?? []) {
      const info = item.volumeInfo;
      if (!info) continue;

      // Google sometimes answers with another edition; only take the ISBN that was asked for.
      const identifiers = (info.industryIdentifiers ?? []).map((id) =>
        id.identifier.replace(/[^0-9Xx]/g, "").toUpperCase(),
      );
      if (identifiers.length > 0 && !identifiers.includes(isbn)) continue;

      const thumbnail = info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail;
      if (!thumbnail) continue;

      // Ask for the largest rendering of the same image, and over https.
      const url = thumbnail
        .replace(/^http:\/\//i, "https://")
        .replace(/&zoom=\d/, "&zoom=0")
        .replace(/&edge=curl/, "");

      const bytes = await fetchImage(url);
      if (bytes) return bytes;
    }

    return null;
  } catch {
    return null;
  }
}

/** Open Library first, Google Books second. Both misses cache as one null. */
async function resolveSource(isbn: string): Promise<Buffer | null> {
  const cached = sources.get(isbn);
  if (cached !== undefined) return cached;

  const bytes = (await fromOpenLibrary(isbn)) ?? (await fromGoogleBooks(isbn));
  remember(sources, isbn, bytes);
  return bytes;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ isbn: string }> },
) {
  // Before any upstream call: an ISBN this instance has never seen costs two requests to Google
  // Books and Open Library, and their quota is not ours to spend on a loop.
  if (!allow("covers", request)) return tooManyRequests();

  const { isbn } = await params;
  const clean = isbn.replace(/[^0-9Xx]/g, "").toUpperCase();
  if (!isIsbn13(clean) && !isIsbn10(clean)) {
    return new Response("Not an ISBN", { status: 400 });
  }

  const size: SizeKey = request.nextUrl.searchParams.get("s") === "S" ? "S" : "L";
  const renderKey = `${clean}-${size}`;

  const hit = rendered.get(renderKey);
  if (hit) {
    return new Response(new Uint8Array(hit.body), {
      status: 200,
      headers: {
        "content-type": hit.type,
        "cache-control": `public, max-age=${CACHE_SECONDS}, immutable`,
      },
    });
  }

  const source = await resolveSource(clean);
  if (!source) {
    return new Response("No cover", {
      status: 404,
      headers: { "cache-control": `public, max-age=${MISS_SECONDS}` },
    });
  }

  try {
    const body = await sharp(source)
      .resize({ width: SIZES[size].width, withoutEnlargement: true })
      .webp({ quality: SIZES[size].quality })
      .toBuffer();

    remember(rendered, renderKey, { body, type: "image/webp" });

    return new Response(new Uint8Array(body), {
      status: 200,
      headers: {
        "content-type": "image/webp",
        "cache-control": `public, max-age=${CACHE_SECONDS}, immutable`,
      },
    });
  } catch {
    // A source that is not a decodable image is a miss, not an error the page has to handle.
    remember(sources, clean, null);
    return new Response("No cover", {
      status: 404,
      headers: { "cache-control": `public, max-age=${MISS_SECONDS}` },
    });
  }
}

import type { NextRequest } from "next/server";
import sharp from "sharp";

/**
 * Cover images by ISBN.
 *
 * The catalogue stores whatever cover the seller has (his own photo or the one the ISBN lookup
 * returned). When there is none, the card asks this route, which reads the Open Library cover for
 * that ISBN, renders it once at the size the page needs, and serves it as WebP.
 *
 * The render is cached twice: in this process, keyed by ISBN and size, and in the browser and any
 * CDN in front of it for 30 days. A cover is fetched and encoded once, never on every request.
 */

const CACHE_SECONDS = 60 * 60 * 24 * 30;
const MAX_ENTRIES = 200;

type Rendered = { body: Buffer; type: string };

const rendered = new Map<string, Rendered>();

/** The two sizes the site asks for: the ruled rows, and everything with a plate to fill. */
const SIZES = {
  S: { width: 320, quality: 78 },
  L: { width: 1200, quality: 80 },
} as const;

type SizeKey = keyof typeof SIZES;

function remember(key: string, value: Rendered) {
  if (rendered.size >= MAX_ENTRIES) {
    const oldest = rendered.keys().next().value;
    if (oldest) rendered.delete(oldest);
  }
  rendered.set(key, value);
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ isbn: string }> },
) {
  const { isbn } = await params;
  const clean = isbn.replace(/[^0-9Xx]/g, "").toUpperCase();
  if (clean.length !== 10 && clean.length !== 13) {
    return new Response("Not an ISBN", { status: 400 });
  }

  const size: SizeKey = request.nextUrl.searchParams.get("s") === "S" ? "S" : "L";
  const key = `${clean}-${size}`;

  const hit = rendered.get(key);
  if (hit) {
    return new Response(new Uint8Array(hit.body), {
      status: 200,
      headers: {
        "content-type": hit.type,
        "cache-control": `public, max-age=${CACHE_SECONDS}, immutable`,
      },
    });
  }

  const upstream = `https://covers.openlibrary.org/b/isbn/${clean}-L.jpg?default=false`;

  try {
    const response = await fetch(upstream, {
      next: { revalidate: CACHE_SECONDS },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return new Response("No cover", { status: 404 });

    const source = Buffer.from(await response.arrayBuffer());
    // Open Library answers 200 with a 1x1 placeholder for some unknown ISBNs.
    if (source.byteLength < 1200) return new Response("No cover", { status: 404 });

    const body = await sharp(source)
      .resize({ width: SIZES[size].width, withoutEnlargement: true })
      .webp({ quality: SIZES[size].quality })
      .toBuffer();

    const value: Rendered = { body, type: "image/webp" };
    remember(key, value);

    return new Response(new Uint8Array(body), {
      status: 200,
      headers: {
        "content-type": value.type,
        "cache-control": `public, max-age=${CACHE_SECONDS}, immutable`,
      },
    });
  } catch {
    return new Response("Cover lookup failed", { status: 502 });
  }
}

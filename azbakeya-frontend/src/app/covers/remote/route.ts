import type { NextRequest } from "next/server";
import sharp from "sharp";
import { isAllowedCoverUrl } from "@/lib/covers";

/**
 * A cover we already have the address of, served from our own host.
 *
 * Listings saved a cover URL from Google Books or Open Library when they were created, and the cards
 * were drawing that address directly. A crawler that fetches a page with twelve of those gets rate
 * limited by Google (429), so the share preview loses its images and the reader sees plates. Nothing
 * in a page may point at an image host that is not ours: this route fetches it once, caches it for a
 * month, and every browser and crawler after that asks azbakeya.com.
 *
 * Only the hosts the cover chain already trusts are allowed, the response has to be a raster image,
 * and the body is capped, so this cannot become a way to fetch arbitrary addresses through us.
 */
const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 5000;
const CACHE_SECONDS = 60 * 60 * 24 * 30;
const MISS_SECONDS = 60 * 60;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"]);
/** The widths a page draws a cover at: a row, a card, and the detail page. */
const WIDTHS = new Set([160, 400, 640]);

/** The width a page asked for, or the original when it asked for none. */
function wantedWidth(value: string | null): number | null {
  const width = Number.parseInt(value ?? "", 10);
  return WIDTHS.has(width) ? width : null;
}

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("u");
  // Only a full address on a host the cover chain trusts. A path of our own - a seller's uploaded
  // photo under /api/uploads - is not for this route: it is served by the upload route itself, and
  // asking this proxy to fetch it is what broke six covers on the homepage.
  if (!raw || raw.startsWith("/") || !isAllowedCoverUrl(raw)) {
    return new Response("Not a cover address", { status: 400 });
  }

  const abort = AbortSignal.timeout(TIMEOUT_MS);
  let upstream: Response;
  try {
    upstream = await fetch(raw, {
      signal: abort,
      redirect: "follow",
      headers: { accept: "image/*" },
      // Next keeps the bytes for a month, so a busy page asks Google once and never again.
      next: { revalidate: CACHE_SECONDS },
    });
  } catch {
    return new Response("No cover", { status: 404, headers: { "cache-control": `public, max-age=${MISS_SECONDS}` } });
  }

  const type = (upstream.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!upstream.ok || !ALLOWED_TYPES.has(type)) {
    return new Response("No cover", {
      status: 404,
      headers: { "cache-control": `public, max-age=${MISS_SECONDS}` },
    });
  }

  const bytes = await upstream.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
    return new Response("No cover", {
      status: 404,
      headers: { "cache-control": `public, max-age=${MISS_SECONDS}` },
    });
  }

  // A card asks for 400px of an original that is often 800, which is the whole point of the width:
  // the reader gets the picture the card draws, not the master behind it. A failed resize falls
  // back to the original rather than to no cover.
  const width = wantedWidth(request.nextUrl.searchParams.get("w"));
  if (width) {
    try {
      const resized = await sharp(Buffer.from(bytes))
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 68 })
        .toBuffer();
      return new Response(new Uint8Array(resized), {
        headers: {
          "content-type": "image/webp",
          "cache-control": `public, max-age=${CACHE_SECONDS}, immutable`,
        },
      });
    } catch {
      // serve the original below
    }
  }

  return new Response(bytes, {
    headers: {
      "content-type": type,
      "cache-control": `public, max-age=${CACHE_SECONDS}, immutable`,
    },
  });
}

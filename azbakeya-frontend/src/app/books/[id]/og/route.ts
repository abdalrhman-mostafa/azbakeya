import { NextResponse } from "next/server";
import sharp, { type OverlayOptions } from "sharp";
import { liveListing } from "@/lib/live";

export const runtime = "nodejs";

const WIDTH = 1200;
const HEIGHT = 630;
const MAX_BYTES = 290 * 1024;
const FETCH_TIMEOUT_MS = 5000;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function fetchImageBuffer(url: string): Promise<Buffer | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: controller.signal, cache: "force-cache" });
      if (!res.ok) return null;
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.startsWith("image/")) return null;
      const arrayBuf = await res.arrayBuffer();
      if (arrayBuf.byteLength < 1024 || arrayBuf.byteLength > 8 * 1024 * 1024) return null;
      return Buffer.from(arrayBuf);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

/**
 * Generates a 1200x630 JPEG (<300 KB) OpenGraph share image for a book listing.
 * Product decision #5: Catalogue cover (Open Library) comes FIRST; seller's uploaded photo is
 * used only as a fallback when no catalogue cover exists.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const book = await liveListing(id);

  if (!book) {
    return new NextResponse("Not found", { status: 404 });
  }

  // 1. Catalogue cover FIRST (Open Library by ISBN)
  let coverBuffer: Buffer | null = null;
  const cleanIsbn = book.isbn?.replace(/[^0-9Xx]/g, "");
  if (cleanIsbn && (cleanIsbn.length === 10 || cleanIsbn.length === 13)) {
    coverBuffer = await fetchImageBuffer(
      `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(cleanIsbn)}-L.jpg?default=false`,
    );
  }

  // 2. Fallback: seller's uploaded photo ONLY when no catalogue cover is available
  if (!coverBuffer) {
    const sellerUrl = book.photos?.[0]?.url || book.coverUrl || null;
    if (sellerUrl && /^https?:\/\//i.test(sellerUrl)) {
      coverBuffer = await fetchImageBuffer(sellerUrl);
    }
  }

  const title = escapeXml((book.title || "Azbakeya").slice(0, 72));
  const author = escapeXml((book.author || "").slice(0, 56));
  const priceText =
    book.priceEgp === null ? "Exchange only" : `${book.priceAsEntered} EGP`;
  const meta = escapeXml(`${book.condition} · ${priceText}`);

  const bgSvg = Buffer.from(`
    <svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      <rect width="${WIDTH}" height="${HEIGHT}" fill="#f1e9db"/>
      <rect x="28" y="28" width="${WIDTH - 56}" height="${HEIGHT - 56}" fill="none" stroke="#bfa989" stroke-width="2"/>
      <rect x="42" y="42" width="380" height="546" fill="#e6d8c2" stroke="#d3c0a7" stroke-width="1"/>
      <text x="470" y="130" font-family="Georgia, serif" font-size="22" letter-spacing="4" fill="#7c6651">AZBAKEYA · أزبكية</text>
      <text x="470" y="250" font-family="Georgia, serif" font-size="44" font-weight="bold" fill="#241a13">${title}</text>
      <text x="470" y="320" font-family="sans-serif" font-size="26" fill="#43301f">${author}</text>
      <line x1="470" y1="365" x2="1120" y2="365" stroke="#d3c0a7" stroke-width="2"/>
      <text x="470" y="430" font-family="sans-serif" font-size="30" font-weight="bold" fill="#7a2e2e">${meta}</text>
      <text x="470" y="540" font-family="sans-serif" font-size="18" fill="#7c6651">Egypt's second-hand book marketplace · Free to list</text>
    </svg>
  `);

  const composites: OverlayOptions[] = [];
  if (coverBuffer) {
    try {
      // Converts WebP/PNG/AVIF/JPEG cleanly to a bounded PNG overlay before final JPEG encoding.
      const resized = await sharp(coverBuffer)
        .resize(332, 498, { fit: "contain", background: { r: 230, g: 216, b: 194, alpha: 1 } })
        .png()
        .toBuffer();
      composites.push({ input: resized, left: 66, top: 66 });
    } catch {
      // Leave the warm plate empty if the source image cannot be decoded.
    }
  }

  let jpeg = await sharp(bgSvg)
    .composite(composites)
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();

  if (jpeg.byteLength > MAX_BYTES) {
    jpeg = await sharp(jpeg).jpeg({ quality: 65, mozjpeg: true }).toBuffer();
  }

  return new NextResponse(new Uint8Array(jpeg), {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(jpeg.byteLength),
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
    },
  });
}

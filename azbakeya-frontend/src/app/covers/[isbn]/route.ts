import type { NextRequest } from "next/server";
import { COVER_MISS_BUDGET, allow, tooManyRequests } from "@/lib/rate-limit";
import { coverResponse, isKnown, isbnKey, resolveIsbnCover, sizeOf } from "@/lib/covers";

/**
 * Cover images by ISBN.
 *
 * The chain itself lives in `@/lib/covers`, which is also where a listing with no ISBN resolves its
 * cover by title and author. This route is the ISBN half: Open Library first, then Google Books,
 * then the plate.
 *
 * The rate limit is spent on cache misses only. A cover already resolved here, or already known to
 * have none, is an image the page asks for again on every visit, and counting those against a
 * budget meant for upstream calls is how a catalogue page ends up with empty plates: a dozen covers
 * per page, eight pages in a minute, and every book after that answers 429.
 */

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

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ isbn: string }> },
) {
  const { isbn } = await params;
  const clean = isbn.replace(/[^0-9Xx]/g, "").toUpperCase();
  if (!isIsbn13(clean) && !isIsbn10(clean)) {
    return new Response("Not an ISBN", { status: 400 });
  }

  const size = sizeOf(request.nextUrl.searchParams.get("s"));
  const key = isbnKey(clean);

  // Before any upstream call: an ISBN this instance has never seen costs two requests to Google
  // Books and Open Library, and their quota is not ours to spend on a loop.
  if (!(await isKnown(key)) && !allow("covers", request, COVER_MISS_BUDGET)) return tooManyRequests();

  return coverResponse(await resolveIsbnCover(clean), size, key);
}

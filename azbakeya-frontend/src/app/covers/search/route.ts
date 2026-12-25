import type { NextRequest } from "next/server";
import { COVER_MISS_BUDGET, allow, tooManyRequests } from "@/lib/rate-limit";
import {
  coverResponse,
  isKnown,
  resolveTitleCover,
  sizeOf,
  titleCacheKey,
  titleWords,
} from "@/lib/covers";

/**
 * Cover images by title and author, for the listings that have no ISBN.
 *
 * A second-hand stall is full of books whose ISBN the seller never typed: an old edition, a
 * paperback with the barcode worn off, a book in Arabic that only ever had an ISBN on the back
 * cover. Those cards used to show the plate and nothing else even when the same book is sitting in
 * Open Library with a cover, so this route asks by title and author instead.
 *
 * Only a hit for the same book is accepted (see `titleMatches`), so a near-miss title still gets
 * the plate, which prints the title the seller gave, rather than someone else's cover.
 */

/** A title long enough to be a title. Below this the search returns whatever is popular. */
const MIN_TITLE_LENGTH = 3;
const MAX_TITLE_LENGTH = 200;

export async function GET(request: NextRequest) {
  const title = (request.nextUrl.searchParams.get("title") ?? "").trim().slice(0, MAX_TITLE_LENGTH);
  const author = (request.nextUrl.searchParams.get("author") ?? "").trim().slice(0, 120) || null;

  if (title.length < MIN_TITLE_LENGTH || titleWords(title).length === 0) {
    return new Response("No title", { status: 400 });
  }

  const size = sizeOf(request.nextUrl.searchParams.get("s"));
  const key = titleCacheKey(title, author, size);

  // Same rule as the ISBN route: only a lookup that will reach an upstream spends the budget.
  if (!(await isKnown(key)) && !allow("covers", request, COVER_MISS_BUDGET)) return tooManyRequests();

  return coverResponse(await resolveTitleCover(title, author, size), size, key);
}

import type { NextRequest } from "next/server";
import { allow, tooManyRequests } from "@/lib/rate-limit";

/**
 * Find a book by its title, so a seller does not have to type what the catalogue already knows.
 *
 * This is an accelerator and nothing more. It answers with a short list of candidates and never
 * picks one: three volumes of the same series carry the same name, and the seller is the only one
 * who knows which of them is on their shelf. An empty answer is a normal answer — the form carries
 * on with the title, the photos and the price, which is all a listing needs.
 *
 * Google Books first, because it is the only source with real Arabic cover art, and it is asked with
 * the deployment's key: without one it answers 429 within a few requests and the lookup quietly
 * becomes Open Library, which knows the titles but rarely has the covers.
 */

const CACHE_SECONDS = 60 * 60 * 24 * 3;
const UPSTREAM_TIMEOUT_MS = 8000;
const MAX_RESULTS = 4;

export interface BookCandidate {
  title: string;
  author: string | null;
  publisher: string | null;
  year: number | null;
  isbn: string | null;
  pageCount: number | null;
  language: string | null;
  description: string | null;
  coverUrl: string | null;
  source: "google-books" | "open-library";
}

function https(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.replace(/^http:\/\//i, "https://");
}

function yearOf(value: string | null | undefined): number | null {
  const match = value?.match(/(1[5-9]\d{2}|20\d{2})/);
  return match ? Number(match[1]) : null;
}

/** Arabic titles arrive with and without diacritics and with either alef; comparison ignores both. */
function normalise(value: string): string {
  return value
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Results whose title actually matches the query come first; the rest are dropped. */
function ranked(query: string, candidates: BookCandidate[]): BookCandidate[] {
  const wanted = normalise(query);
  const scored = candidates
    .map((candidate) => {
      const title = normalise(candidate.title);
      let score = 0;
      if (title === wanted) score = 3;
      else if (title.startsWith(wanted)) score = 2;
      else if (title.includes(wanted) || wanted.includes(title)) score = 1;
      // A candidate with a cover is more useful than one without, and that is the whole point.
      if (candidate.coverUrl) score += 0.5;
      return { candidate, score };
    })
    .filter((entry) => entry.score >= 1)
    .sort((a, b) => b.score - a.score);

  const seen = new Set<string>();
  const unique: BookCandidate[] = [];
  for (const { candidate } of scored) {
    const key = `${normalise(candidate.title)}|${candidate.year ?? ""}|${normalise(candidate.author ?? "")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(candidate);
    if (unique.length === MAX_RESULTS) break;
  }
  return unique;
}

async function fromGoogle(query: string): Promise<BookCandidate[]> {
  const key = process.env.GOOGLE_BOOKS_API_KEY;
  const url =
    `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(`intitle:${query}`)}` +
    `&maxResults=20&printType=books&country=US${key ? `&key=${key}` : ""}`;

  const response = await fetch(url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!response.ok) return [];

  const body = (await response.json()) as {
    items?: {
      volumeInfo?: {
        title?: string;
        subtitle?: string;
        authors?: string[];
        publisher?: string;
        publishedDate?: string;
        language?: string;
        pageCount?: number;
        description?: string;
        imageLinks?: { thumbnail?: string; smallThumbnail?: string };
        industryIdentifiers?: { type: string; identifier: string }[];
      };
    }[];
  };

  return (body.items ?? []).flatMap((item) => {
    const info = item.volumeInfo;
    if (!info?.title) return [];
    const isbn = (info.industryIdentifiers ?? []).find((id) => id.type === "ISBN_13")?.identifier ?? null;
    return [
      {
        title: info.title.trim(),
        author: info.authors?.filter(Boolean).join(", ") ?? null,
        publisher: info.publisher?.trim() ?? null,
        year: yearOf(info.publishedDate),
        isbn: isbn?.replace(/[^0-9Xx]/g, "") ?? null,
        pageCount: typeof info.pageCount === "number" && info.pageCount > 0 ? info.pageCount : null,
        language: info.language ?? null,
        description: info.description?.trim() ?? null,
        coverUrl: https(info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail),
        source: "google-books" as const,
      },
    ];
  });
}

async function fromOpenLibrary(query: string): Promise<BookCandidate[]> {
  const url =
    `https://openlibrary.org/search.json?title=${encodeURIComponent(query)}` +
    `&limit=20&fields=title,author_name,first_publish_year,publisher,cover_i,isbn,language,number_of_pages_median`;
  const response = await fetch(url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!response.ok) return [];

  const body = (await response.json()) as {
    docs?: {
      title?: string;
      author_name?: string[];
      first_publish_year?: number;
      publisher?: string[];
      cover_i?: number;
      isbn?: string[];
      language?: string[];
      number_of_pages_median?: number;
    }[];
  };

  return (body.docs ?? []).flatMap((doc) => {
    if (!doc.title) return [];
    // A cover id is only usable when it is a positive integer: it goes straight into a URL.
    const coverId = Number.isInteger(doc.cover_i) && (doc.cover_i ?? 0) > 0 ? doc.cover_i : null;
    return [
      {
        title: doc.title,
        author: doc.author_name?.slice(0, 2).join(", ") ?? null,
        publisher: doc.publisher?.[0] ?? null,
        year: doc.first_publish_year ?? null,
        isbn: doc.isbn?.[0]?.replace(/[^0-9Xx]/g, "") ?? null,
        pageCount: doc.number_of_pages_median ?? null,
        language: doc.language?.[0] ?? null,
        description: null,
        coverUrl: coverId ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg` : null,
        source: "open-library" as const,
      },
    ];
  });
}

export async function GET(request: NextRequest) {
  // Before any upstream call: a script walking titles would spend the day's quota in a minute.
  if (!allow("book-lookup", request)) return tooManyRequests();

  const query = (request.nextUrl.searchParams.get("q") ?? "").trim();
  if (query.length < 2) {
    return Response.json({ results: [] }, { headers: { "cache-control": "no-store" } });
  }

  // Every failure is an empty answer: the seller types the book, which is what they would have done
  // before this existed. Nothing here is allowed to turn into an error on the sell page.
  try {
    const google = ranked(query, await fromGoogle(query));
    if (google.length > 0) {
      return Response.json({ results: google }, { headers: { "cache-control": `public, max-age=${CACHE_SECONDS}` } });
    }
    const openLibrary = ranked(query, await fromOpenLibrary(query));
    return Response.json(
      { results: openLibrary },
      { headers: { "cache-control": `public, max-age=${CACHE_SECONDS}` } },
    );
  } catch {
    return Response.json({ results: [] }, { headers: { "cache-control": "no-store" } });
  }
}

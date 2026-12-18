import type { NextRequest } from "next/server";
import { allow, tooManyRequests } from "@/lib/rate-limit";

/**
 * ISBN lookup for the sell flow.
 *
 * Google Books first (richer metadata), Open Library second. Nothing is invented: when neither
 * source knows the ISBN the route answers 404 and the form tells the seller to type the details.
 * Answers are cached for a week, so a repeated scan of the same book costs one request.
 *
 * The answer carries the page count as well as the bibliographic fields, because the count is the
 * field a seller is least likely to know off the shelf and the one both sources usually do have:
 * Google Books gives `pageCount`, Open Library gives `number_of_pages`. Google Books answers 429
 * once its anonymous daily quota is spent, and then Open Library answers alone, which is also the
 * source that actually carries the Arabic catalogue.
 */

const CACHE_SECONDS = 60 * 60 * 24 * 7;

export interface IsbnBook {
  isbn: string;
  title: string | null;
  author: string | null;
  publisher: string | null;
  publishedYear: number | null;
  language: string | null;
  pageCount: number | null;
  coverUrl: string | null;
  categories: string[];
  source: "google-books" | "open-library";
}

function cleanIsbn(raw: string): string | null {
  const digits = raw.replace(/[^0-9Xx]/g, "").toUpperCase();
  if (digits.length === 13) {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
    return (10 - (sum % 10)) % 10 === Number(digits[12]) ? digits : null;
  }
  if (digits.length === 10) {
    let sum = 0;
    for (let i = 0; i < 10; i++) {
      const value = digits[i] === "X" ? 10 : Number(digits[i]);
      if (Number.isNaN(value)) return null;
      sum += value * (10 - i);
    }
    return sum % 11 === 0 ? digits : null;
  }
  return null;
}

function https(url: string | undefined | null): string | null {
  if (!url) return null;
  return url.replace(/^http:\/\//i, "https://");
}

function year(value: string | null | undefined): number | null {
  const match = value?.match(/(1[5-9]\d{2}|20\d{2})/);
  return match ? Number(match[1]) : null;
}

async function fromGoogle(isbn: string): Promise<IsbnBook | null> {
  const response = await fetch(
    `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&maxResults=5&country=US`,
    { next: { revalidate: CACHE_SECONDS }, signal: AbortSignal.timeout(8000) },
  );
  if (!response.ok) return null;

  const body = (await response.json()) as {
    items?: {
      volumeInfo?: {
        title?: string;
        authors?: string[];
        publisher?: string;
        publishedDate?: string;
        language?: string;
        pageCount?: number;
        categories?: string[];
        imageLinks?: { thumbnail?: string; smallThumbnail?: string };
        industryIdentifiers?: { type: string; identifier: string }[];
      };
    }[];
  };

  for (const item of body.items ?? []) {
    const info = item.volumeInfo;
    if (!info?.title) continue;

    // Google sometimes returns a different edition; only accept the ISBN we asked for.
    const identifiers = (info.industryIdentifiers ?? []).map((id) =>
      id.identifier.replace(/[^0-9Xx]/g, "").toUpperCase(),
    );
    if (identifiers.length > 0 && !identifiers.includes(isbn)) continue;

    return {
      isbn,
      title: info.title.trim(),
      author: info.authors?.filter(Boolean).join(", ") ?? null,
      publisher: info.publisher?.trim() ?? null,
      publishedYear: year(info.publishedDate),
      language: info.language ?? null,
      pageCount: typeof info.pageCount === "number" && info.pageCount > 0 ? info.pageCount : null,
      coverUrl: https(info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail),
      categories: info.categories ?? [],
      source: "google-books",
    };
  }

  return null;
}

async function fromOpenLibrary(isbn: string): Promise<IsbnBook | null> {
  const response = await fetch(
    `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`,
    { next: { revalidate: CACHE_SECONDS }, signal: AbortSignal.timeout(8000) },
  );
  if (!response.ok) return null;

  const body = (await response.json()) as Record<
    string,
    {
      title?: string;
      authors?: { name: string }[];
      publishers?: { name: string }[];
      publish_date?: string;
      number_of_pages?: number;
      subjects?: { name: string }[];
      cover?: { medium?: string; large?: string; small?: string };
    }
  >;

  const book = body[`ISBN:${isbn}`];
  if (!book?.title) return null;

  return {
    isbn,
    title: book.title.trim(),
    author: book.authors?.map((a) => a.name).join(", ") ?? null,
    publisher: book.publishers?.map((p) => p.name).join(", ") ?? null,
    publishedYear: year(book.publish_date),
    language: null,
    pageCount:
      typeof book.number_of_pages === "number" && book.number_of_pages > 0
        ? book.number_of_pages
        : null,
    coverUrl: https(book.cover?.medium ?? book.cover?.large ?? book.cover?.small),
    categories: book.subjects?.map((s) => s.name).slice(0, 6) ?? [],
    source: "open-library",
  };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ isbn: string }> },
) {
  // Before any upstream call: Google Books has a per-IP daily quota and no key here, so a script
  // walking ISBNs can take the lookup away from everyone for the rest of the day.
  if (!allow("isbn", request)) return tooManyRequests();

  const { isbn: raw } = await params;
  const isbn = cleanIsbn(raw);
  if (!isbn) {
    return Response.json({ error: "That is not a valid ISBN-10 or ISBN-13." }, { status: 400 });
  }

  try {
    const book = (await fromGoogle(isbn)) ?? (await fromOpenLibrary(isbn));
    if (!book) {
      return Response.json(
        {
          error:
            "No book found for this ISBN. Check the number, or type the title and author yourself.",
        },
        { status: 404 },
      );
    }
    return Response.json(book, {
      headers: { "cache-control": `public, max-age=${CACHE_SECONDS}` },
    });
  } catch {
    return Response.json(
      { error: "The book lookup did not answer. Type the details, or try the scan again." },
      { status: 502 },
    );
  }
}

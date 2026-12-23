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
const MAX_JSON_BYTES = 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 8000;

function isJsonContentType(header: string | null): boolean {
  if (!header) return false;
  const mediaType = header.split(";")[0]?.trim().toLowerCase() ?? "";
  return mediaType === "application/json" || mediaType.endsWith("+json");
}

async function readJsonWithLimit<T>(response: Response, maxBytes: number): Promise<T | null> {
  const contentLength = response.headers.get("content-length");
  if (contentLength) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
  }
  if (!response.body) return null;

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
  return JSON.parse(Buffer.concat(chunks, total).toString("utf8")) as T;
}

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
  if (/^[0-9]{13}$/.test(digits)) {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
    return (10 - (sum % 10)) % 10 === Number(digits[12]) ? digits : null;
  }
  if (/^[0-9]{9}[0-9X]$/.test(digits)) {
    let sum = 0;
    for (let i = 0; i < 10; i++) {
      const value = digits[i] === "X" ? 10 : Number(digits[i]);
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

/**
 * One source's answer: the book, or a note that the source itself could not answer. The difference
 * matters, because "this source is down" and "this book is not in the catalogue" are different
 * things to tell a seller, and only one of them means they should try again later.
 */
type Source = { book: IsbnBook | null; failed: boolean };

async function fromGoogle(isbn: string): Promise<Source> {
  const response = await fetch(
    `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(isbn)}&maxResults=5&country=US`,
    {
      next: { revalidate: CACHE_SECONDS },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      redirect: "manual",
    },
  );
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => undefined);
    return { book: null, failed: true };
  }
  // A quota refusal is the source being unavailable, not the book being unknown.
  if (!response.ok) return { book: null, failed: response.status === 429 || response.status >= 500 };
  if (!isJsonContentType(response.headers.get("content-type"))) {
    await response.body?.cancel().catch(() => undefined);
    return { book: null, failed: true };
  }

  const body = await readJsonWithLimit<{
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
  }>(response, MAX_JSON_BYTES);
  if (!body) return { book: null, failed: true };

  for (const item of body.items ?? []) {
    const info = item.volumeInfo;
    if (!info?.title) continue;

    // Google sometimes returns a different edition; only accept the ISBN we asked for.
    const identifiers = (info.industryIdentifiers ?? []).map((id) =>
      id.identifier.replace(/[^0-9Xx]/g, "").toUpperCase(),
    );
    if (identifiers.length > 0 && !identifiers.includes(isbn)) continue;

    return {
      failed: false,
      book: {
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
      },
    };
  }

  return { book: null, failed: false };
}

async function fromOpenLibrary(isbn: string): Promise<Source> {
  const response = await fetch(
    `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(isbn)}&format=json&jscmd=data`,
    {
      next: { revalidate: CACHE_SECONDS },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      redirect: "manual",
    },
  );
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => undefined);
    return { book: null, failed: true };
  }
  if (!response.ok) return { book: null, failed: response.status >= 500 };
  if (!isJsonContentType(response.headers.get("content-type"))) {
    await response.body?.cancel().catch(() => undefined);
    return { book: null, failed: true };
  }

  const body = await readJsonWithLimit<
    Record<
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
    >
  >(response, MAX_JSON_BYTES);
  if (!body) return { book: null, failed: true };

  const book = body[`ISBN:${isbn}`];
  if (!book?.title) return { book: null, failed: false };

  return {
    failed: false,
    book: {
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
    },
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

  const unavailable = () =>
    Response.json(
      {
        unavailable: true,
        error: "The book lookup did not answer. Type the details, or try the scan again.",
      },
      { status: 200, headers: { "cache-control": "no-store" } },
    );

  try {
    const google = await fromGoogle(isbn);
    if (google.book) {
      return Response.json(google.book, {
        headers: { "cache-control": `public, max-age=${CACHE_SECONDS}` },
      });
    }

    const openLibrary = await fromOpenLibrary(isbn);
    if (openLibrary.book) {
      return Response.json(openLibrary.book, {
        headers: { "cache-control": `public, max-age=${CACHE_SECONDS}` },
      });
    }

    // Every source that could have answered failed to: that is our lookup being down, and the
    // seller is told to type the details rather than shown a broken request.
    if (google.failed && openLibrary.failed) return unavailable();

    return Response.json(
      {
        error:
          "No book found for this ISBN. Check the number, or type the title and author yourself.",
      },
      { status: 404 },
    );
  } catch {
    return unavailable();
  }
}

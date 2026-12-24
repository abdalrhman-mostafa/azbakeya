import type { MetadataRoute } from "next";
import { apiGet } from "@/lib/api";
import { SITE_URL } from "@/lib/seo";

/**
 * The map of the site: every page a stranger may read, in both languages, and every book on sale.
 *
 * The catalogue is the reason this file is generated rather than written out: each listing is a
 * page of its own, and a sitemap that names only the front pages asks a crawler to discover the
 * books by following the catalogue, which is the slowest path to the one thing the site has.
 *
 * What is not here: anything behind a session (dashboard, messages, favourites, the sell form,
 * which sends a guest to sign in).
 * Those pages carry a noindex header instead, so a crawler that reaches one leaves it alone.
 */

/**
 * Built per request, not at build time: the image is built without the API in reach, so a sitemap
 * generated during the build would carry the front pages and no books at all.
 */
export const dynamic = "force-dynamic";

/** The API's own ceiling per page, and a bound on how many pages one request will walk. */
const PAGE_SIZE = 60;
const MAX_PAGES = 20;

interface ListingRow {
  id: string;
  createdAt: string;
}

/**
 * Every active listing, newest first, in as few calls as the API allows. A failure returns what was
 * read so far rather than throwing: a sitemap missing its newest books is a smaller problem than a
 * sitemap that returns a 500 to a crawler.
 */
async function catalogue(): Promise<ListingRow[]> {
  const rows: ListingRow[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const body = await apiGet<{ items: ListingRow[]; page: number; totalPages: number }>(
      `/api/listings?pageSize=${PAGE_SIZE}&page=${page}&sort=newest`,
    );
    if (!body) break;
    rows.push(...body.items);
    if (page >= body.totalPages) break;
  }
  return rows;
}

/** The pages that exist in both languages, with the address each one answers at. */
const PAIRS: { ar: string; en: string; priority: number; changeFrequency: "daily" | "weekly" | "monthly" }[] = [
  { ar: "/ar", en: "/", priority: 1, changeFrequency: "daily" },
  { ar: "/ar/browse", en: "/browse", priority: 0.9, changeFrequency: "daily" },
  { ar: "/ar/azbakeya-book-market", en: "/azbakeya-book-market", priority: 0.8, changeFrequency: "monthly" },
  { ar: "/ar/about", en: "/about", priority: 0.5, changeFrequency: "monthly" },
  { ar: "/ar/plans", en: "/plans", priority: 0.4, changeFrequency: "monthly" },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const books = await catalogue();

  const pages: MetadataRoute.Sitemap = PAIRS.flatMap((pair) => {
    const languages = {
      ar: `${SITE_URL}${pair.ar}`,
      en: `${SITE_URL}${pair.en}`,
      "x-default": `${SITE_URL}${pair.ar}`,
    };
    return [pair.ar, pair.en].map((path) => ({
      url: `${SITE_URL}${path}`,
      changeFrequency: pair.changeFrequency,
      priority: pair.priority,
      alternates: { languages },
    }));
  });

  const listings: MetadataRoute.Sitemap = books.flatMap((book) => {
    const ar = `${SITE_URL}/ar/books/${book.id}`;
    const en = `${SITE_URL}/books/${book.id}`;
    const languages = { ar, en, "x-default": ar };
    const lastModified = book.createdAt ? new Date(book.createdAt) : undefined;
    return [
      { url: ar, lastModified, changeFrequency: "weekly" as const, priority: 0.6, alternates: { languages } },
      { url: en, lastModified, changeFrequency: "weekly" as const, priority: 0.6, alternates: { languages } },
    ];
  });

  return [...pages, ...listings];
}

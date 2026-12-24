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
  sellerId?: string | null;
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
  { ar: "/", en: "/en", priority: 1, changeFrequency: "daily" },
  { ar: "/browse", en: "/en/browse", priority: 0.9, changeFrequency: "daily" },
  { ar: "/azbakeya-book-market", en: "/en/azbakeya-book-market", priority: 0.8, changeFrequency: "monthly" },
  { ar: "/about", en: "/en/about", priority: 0.5, changeFrequency: "monthly" },
  { ar: "/guide", en: "/en/guide", priority: 0.5, changeFrequency: "monthly" },
];

/**
 * The shops that have a short address, found through the sellers behind the listings. There is no
 * endpoint that lists stores, and a shop page is exactly the page a shop wants found, so the sellers
 * named by the catalogue are asked for theirs. A failure here costs the shops their entries, not the
 * sitemap.
 */
async function storeSlugs(rows: ListingRow[]): Promise<string[]> {
  const ids = [...new Set(rows.map((row) => row.sellerId).filter((id): id is string => Boolean(id)))];
  const slugs: string[] = [];
  for (const id of ids) {
    const store = await apiGet<{ slug?: string | null }>(`/api/bookstores/${id}`);
    if (store?.slug) slugs.push(store.slug);
  }
  return slugs;
}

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
    const ar = `${SITE_URL}/books/${book.id}`;
    const en = `${SITE_URL}/en/books/${book.id}`;
    const languages = { ar, en, "x-default": ar };
    const lastModified = book.createdAt ? new Date(book.createdAt) : undefined;
    return [
      { url: ar, lastModified, changeFrequency: "weekly" as const, priority: 0.6, alternates: { languages } },
      { url: en, lastModified, changeFrequency: "weekly" as const, priority: 0.6, alternates: { languages } },
    ];
  });

  // The shops' own addresses, /s/{slug}, which are the ones they print and the ones a search should
  // find. They belong to a shop, so they sit above a single book and below the catalogue.
  const stores: MetadataRoute.Sitemap = (await storeSlugs(books)).flatMap((slug) => {
    const ar = `${SITE_URL}/s/${encodeURIComponent(slug)}`;
    const en = `${SITE_URL}/en/s/${encodeURIComponent(slug)}`;
    const languages = { ar, en, "x-default": ar };
    return [
      { url: ar, changeFrequency: "weekly" as const, priority: 0.7, alternates: { languages } },
      { url: en, changeFrequency: "weekly" as const, priority: 0.7, alternates: { languages } },
    ];
  });

  return [...pages, ...stores, ...listings];
}

import type { MetadataRoute } from "next";
import { liveGenres, liveListings } from "@/lib/live";

const BASE = "https://azbakeya.com";

// Revalidate once per hour so crawlers never trigger a DB scan on every request.
// Removed (soft-deleted), expired, sold, and draft listings are filtered out by the API
// (status = 'ACTIVE' AND deleted_at IS NULL), so they drop from the sitemap on the next
// hourly revalidation cycle.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const both = { ar: `${BASE}/`, en: `${BASE}/en`, "x-default": `${BASE}/` };
  const browse = { ar: `${BASE}/browse`, en: `${BASE}/en/browse`, "x-default": `${BASE}/browse` };
  const sell = { ar: `${BASE}/sell`, en: `${BASE}/en/sell`, "x-default": `${BASE}/sell` };
  const favorites = { ar: `${BASE}/favorites`, en: `${BASE}/en/favorites`, "x-default": `${BASE}/favorites` };
  const about = { ar: `${BASE}/about`, en: `${BASE}/en/about`, "x-default": `${BASE}/about` };
  const plans = { ar: `${BASE}/plans`, en: `${BASE}/en/plans`, "x-default": `${BASE}/plans` };

  const entries: MetadataRoute.Sitemap = [
    { url: `${BASE}/`, lastModified: now, changeFrequency: "daily", priority: 1, alternates: { languages: both } },
    { url: `${BASE}/en`, lastModified: now, changeFrequency: "daily", priority: 1, alternates: { languages: both } },
    { url: `${BASE}/browse`, lastModified: now, changeFrequency: "daily", priority: 0.9, alternates: { languages: browse } },
    { url: `${BASE}/en/browse`, lastModified: now, changeFrequency: "daily", priority: 0.9, alternates: { languages: browse } },
    { url: `${BASE}/sell`, changeFrequency: "monthly", priority: 0.7, alternates: { languages: sell } },
    { url: `${BASE}/en/sell`, changeFrequency: "monthly", priority: 0.7, alternates: { languages: sell } },
    { url: `${BASE}/favorites`, changeFrequency: "weekly", priority: 0.4, alternates: { languages: favorites } },
    { url: `${BASE}/en/favorites`, changeFrequency: "weekly", priority: 0.4, alternates: { languages: favorites } },
    { url: `${BASE}/about`, changeFrequency: "monthly", priority: 0.5, alternates: { languages: about } },
    { url: `${BASE}/en/about`, changeFrequency: "monthly", priority: 0.5, alternates: { languages: about } },
    { url: `${BASE}/plans`, changeFrequency: "monthly", priority: 0.4, alternates: { languages: plans } },
    { url: `${BASE}/en/plans`, changeFrequency: "monthly", priority: 0.4, alternates: { languages: plans } },
  ];

  // Genre browse pages (both locales)
  const genres = await liveGenres();
  for (const genre of genres) {
    const q = encodeURIComponent(genre.nameEn);
    const alts = {
      ar: `${BASE}/browse?genre=${q}`,
      en: `${BASE}/en/browse?genre=${q}`,
      "x-default": `${BASE}/browse?genre=${q}`,
    };
    entries.push(
      { url: `${BASE}/browse?genre=${q}`, lastModified: now, changeFrequency: "daily", priority: 0.7, alternates: { languages: alts } },
      { url: `${BASE}/en/browse?genre=${q}`, lastModified: now, changeFrequency: "daily", priority: 0.7, alternates: { languages: alts } },
    );
  }

  // Published (ACTIVE) listings — both locales
  const pageSize = 60;
  for (let page = 1; page <= 10; page++) {
    const res = await liveListings(`page=${page}&pageSize=${pageSize}&sort=newest`);
    if (!res.reachable || res.listings.length === 0) break;
    for (const book of res.listings) {
      const alts = {
        ar: `${BASE}/books/${book.id}`,
        en: `${BASE}/en/books/${book.id}`,
        "x-default": `${BASE}/books/${book.id}`,
      };
      const lastModified = book.listedAt ? new Date(book.listedAt) : now;
      entries.push(
        { url: `${BASE}/books/${book.id}`, lastModified, changeFrequency: "weekly", priority: 0.8, alternates: { languages: alts } },
        { url: `${BASE}/en/books/${book.id}`, lastModified, changeFrequency: "weekly", priority: 0.8, alternates: { languages: alts } },
      );
    }
    if (res.listings.length < pageSize || page * pageSize >= res.total) break;
  }

  return entries;
}

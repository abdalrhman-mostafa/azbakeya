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
  const both = { ar: `${BASE}/ar`, en: `${BASE}/`, "x-default": `${BASE}/ar` };
  const browse = { ar: `${BASE}/ar/browse`, en: `${BASE}/browse`, "x-default": `${BASE}/ar/browse` };
  const sell = { ar: `${BASE}/ar/sell`, en: `${BASE}/sell`, "x-default": `${BASE}/ar/sell` };
  const favorites = { ar: `${BASE}/ar/favorites`, en: `${BASE}/favorites`, "x-default": `${BASE}/ar/favorites` };
  const about = { ar: `${BASE}/ar/about`, en: `${BASE}/about`, "x-default": `${BASE}/ar/about` };
  const plans = { ar: `${BASE}/ar/plans`, en: `${BASE}/plans`, "x-default": `${BASE}/ar/plans` };

  const entries: MetadataRoute.Sitemap = [
    { url: `${BASE}/`, lastModified: now, changeFrequency: "daily", priority: 1, alternates: { languages: both } },
    { url: `${BASE}/ar`, lastModified: now, changeFrequency: "daily", priority: 1, alternates: { languages: both } },
    { url: `${BASE}/browse`, lastModified: now, changeFrequency: "daily", priority: 0.9, alternates: { languages: browse } },
    { url: `${BASE}/ar/browse`, lastModified: now, changeFrequency: "daily", priority: 0.9, alternates: { languages: browse } },
    { url: `${BASE}/sell`, changeFrequency: "monthly", priority: 0.7, alternates: { languages: sell } },
    { url: `${BASE}/ar/sell`, changeFrequency: "monthly", priority: 0.7, alternates: { languages: sell } },
    { url: `${BASE}/favorites`, changeFrequency: "weekly", priority: 0.4, alternates: { languages: favorites } },
    { url: `${BASE}/ar/favorites`, changeFrequency: "weekly", priority: 0.4, alternates: { languages: favorites } },
    { url: `${BASE}/about`, changeFrequency: "monthly", priority: 0.5, alternates: { languages: about } },
    { url: `${BASE}/ar/about`, changeFrequency: "monthly", priority: 0.5, alternates: { languages: about } },
    { url: `${BASE}/plans`, changeFrequency: "monthly", priority: 0.4, alternates: { languages: plans } },
    { url: `${BASE}/ar/plans`, changeFrequency: "monthly", priority: 0.4, alternates: { languages: plans } },
  ];

  // Genre browse pages (both locales)
  const genres = await liveGenres();
  for (const genre of genres) {
    const q = encodeURIComponent(genre.nameEn);
    const alts = {
      ar: `${BASE}/ar/browse?genre=${q}`,
      en: `${BASE}/browse?genre=${q}`,
      "x-default": `${BASE}/ar/browse?genre=${q}`,
    };
    entries.push(
      { url: `${BASE}/browse?genre=${q}`, lastModified: now, changeFrequency: "daily", priority: 0.7, alternates: { languages: alts } },
      { url: `${BASE}/ar/browse?genre=${q}`, lastModified: now, changeFrequency: "daily", priority: 0.7, alternates: { languages: alts } },
    );
  }

  // Published (ACTIVE) listings — paginated up to 500 to keep generation bounded.
  const pageSize = 60;
  for (let page = 1; page <= 10; page++) {
    const res = await liveListings(`page=${page}&pageSize=${pageSize}&sort=newest`);
    if (!res.reachable || res.listings.length === 0) break;
    for (const book of res.listings) {
      entries.push({
        url: `${BASE}/books/${book.id}`,
        lastModified: book.listedAt ? new Date(book.listedAt) : now,
        changeFrequency: "weekly",
        priority: 0.8,
      });
    }
    if (res.listings.length < pageSize || page * pageSize >= res.total) break;
  }

  return entries;
}

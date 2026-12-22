import type { MetadataRoute } from "next";

const BASE = "https://azbakeya.com";

/**
 * One sitemap for both languages. The routes that exist in both carry their alternates and an
 * x-default on the Arabic page; the English-only routes are listed once, because there is no
 * Arabic page to point at yet.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const both = { ar: `${BASE}/ar`, en: `${BASE}/`, "x-default": `${BASE}/ar` };
  const browse = { ar: `${BASE}/ar/browse`, en: `${BASE}/browse`, "x-default": `${BASE}/ar/browse` };
  const sell = { ar: `${BASE}/ar/sell`, en: `${BASE}/sell`, "x-default": `${BASE}/ar/sell` };
  const favorites = { ar: `${BASE}/ar/favorites`, en: `${BASE}/favorites`, "x-default": `${BASE}/ar/favorites` };
  const about = { ar: `${BASE}/ar/about`, en: `${BASE}/about`, "x-default": `${BASE}/ar/about` };
  const plans = { ar: `${BASE}/ar/plans`, en: `${BASE}/plans`, "x-default": `${BASE}/ar/plans` };
  const dashboard = { ar: `${BASE}/ar/dashboard`, en: `${BASE}/dashboard`, "x-default": `${BASE}/ar/dashboard` };
  const messages = { ar: `${BASE}/ar/messages`, en: `${BASE}/messages`, "x-default": `${BASE}/ar/messages` };
  return [
    { url: `${BASE}/`, lastModified: new Date(), changeFrequency: "daily", priority: 1, alternates: { languages: both } },
    { url: `${BASE}/ar`, lastModified: new Date(), changeFrequency: "daily", priority: 1, alternates: { languages: both } },
    { url: `${BASE}/browse`, changeFrequency: "daily", priority: 0.9, alternates: { languages: browse } },
    { url: `${BASE}/ar/browse`, changeFrequency: "daily", priority: 0.9, alternates: { languages: browse } },
    { url: `${BASE}/sell`, changeFrequency: "monthly", priority: 0.7, alternates: { languages: sell } },
    { url: `${BASE}/ar/sell`, changeFrequency: "monthly", priority: 0.7, alternates: { languages: sell } },
    { url: `${BASE}/favorites`, changeFrequency: "weekly", priority: 0.4, alternates: { languages: favorites } },
    { url: `${BASE}/ar/favorites`, changeFrequency: "weekly", priority: 0.4, alternates: { languages: favorites } },
    { url: `${BASE}/about`, changeFrequency: "monthly", priority: 0.5, alternates: { languages: about } },
    { url: `${BASE}/ar/about`, changeFrequency: "monthly", priority: 0.5, alternates: { languages: about } },
    { url: `${BASE}/plans`, changeFrequency: "monthly", priority: 0.4, alternates: { languages: plans } },
    { url: `${BASE}/ar/plans`, changeFrequency: "monthly", priority: 0.4, alternates: { languages: plans } },
    { url: `${BASE}/ar/dashboard`, changeFrequency: "weekly", priority: 0.3, alternates: { languages: dashboard } },
    { url: `${BASE}/ar/messages`, changeFrequency: "weekly", priority: 0.3, alternates: { languages: messages } },
  ];
}

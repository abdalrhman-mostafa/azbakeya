import type { MetadataRoute } from "next";

const BASE = "https://azbakeya.com";

/**
 * robots.txt policy:
 * - Public pages are crawlable by search engines and AI discovery crawlers.
 * - /admin and private /api/* routes are intentionally NOT disallowed here so crawlers can read
 *   their `noindex` headers/meta tags rather than indexing blind URLs.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
      },
      {
        userAgent: ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended"],
        allow: ["/", "/en", "/browse", "/en/browse", "/books/", "/en/books/", "/sellers/", "/en/sellers/", "/about", "/en/about", "/llms.txt"],
      },
    ],
    sitemap: `${BASE}/sitemap.xml`,
    host: BASE,
  };
}

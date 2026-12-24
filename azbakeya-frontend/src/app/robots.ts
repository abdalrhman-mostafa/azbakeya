import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

/**
 * What a crawler may fetch, and where the map of the site is.
 *
 * The pages behind a session are not listed here on purpose: they carry a noindex header instead
 * (see the middleware), because a page that is blocked here is never read, and a page that is never
 * read cannot be told to leave the index. Only the API, the console and the health check are shut
 * outright: nothing there belongs in a search result and nothing links to it.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/admin", "/admin/", "/healthz"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}

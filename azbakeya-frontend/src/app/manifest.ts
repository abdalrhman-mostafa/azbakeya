import type { MetadataRoute } from "next";

/**
 * The site's own icon, for a phone that pins it to a home screen: the monogram where the space is
 * small, the wordmark where it can be read. The palette is the page's own cream and oxblood, so the
 * icon looks like the site rather than like a default.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Azbakeya — Give Books a Second Life",
    short_name: "Azbakeya",
    description:
      "Egypt's second-hand book marketplace. Discover pre-loved books, contact sellers directly, and list your own books for free.",
    start_url: "/",
    display: "standalone",
    background_color: "#f1e9db",
    theme_color: "#f1e9db",
    // The interface is English until the Arabic locale ships; these move with it.
    lang: "en",
    dir: "ltr",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

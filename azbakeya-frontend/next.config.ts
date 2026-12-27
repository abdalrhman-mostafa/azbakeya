import type { NextConfig } from "next";

/**
 * Security headers for every page the site serves.
 *
 * The API sets its own headers for the JSON surface (SecurityMiddleware); these are for the HTML.
 * Two of them do the real work:
 *
 *   - `frame-ancestors 'none'` with `X-Frame-Options: DENY`, so no page can be dropped into someone
 *     else's iframe with a button drawn on top of it. The API's double-submit CSRF token does not
 *     help there: the click comes from the real page, in the real browser.
 *   - a CSP that keeps script, connect, font and frame sources on this origin.
 *
 * `script-src` has to allow inline scripts because Next inlines its own bootstrap and hydration
 * data into the HTML. Apart from that the site loads exactly two scripts from outside this origin,
 * both of them analytics and both named here one by one: GoatCounter (gc.zgo.at) and Google
 * Analytics 4 (www.googletagmanager.com). No other third-party script, no external font (the woff2
 * files are served from /fonts) and no external stylesheet is allowed.
 *
 * `script-src` also has to allow `eval` while the dev server runs: React's development build
 * reconstructs callstacks through `eval`, and without it every page throws "eval() is not supported
 * in this environment" and the app never hydrates. That exemption is development only. The built
 * site keeps `eval` out of the policy, because React never uses it in production and the whole
 * point of this header is that an injected string cannot become code.
 *
 * `img-src` allows any https host because a listing's cover is a URL the seller supplied, and the
 * object-storage domain is configured per deployment rather than known here.
 */
function securityHeaders(): { key: string; value: string }[] {
  const production = process.env.NODE_ENV === "production";

  const contentSecurityPolicy = [
    "default-src 'self'",
    production
      ? "script-src 'self' 'unsafe-inline' https://gc.zgo.at https://www.googletagmanager.com"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://gc.zgo.at https://www.googletagmanager.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    // The dev server's hot reload talks over a websocket on this origin; the built site does not.
    // Sentry's browser SDK sends its events to the project's own ingestion host, which is a
    // different origin from this one, so that host is named here. GA4 posts each page view to a
    // collector on google-analytics.com and loads the tag itself from googletagmanager.com, so
    // those two hosts are named as well. Nothing else leaves this origin.
    production
      ? "connect-src 'self' https://o4512663496163328.ingest.de.sentry.io https://azbakeya.goatcounter.com https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com"
      : "connect-src 'self' ws: wss: https://o4512663496163328.ingest.de.sentry.io https://azbakeya.goatcounter.com https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  const headers = [
    { key: "Content-Security-Policy", value: contentSecurityPolicy },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // The ISBN scanner needs the camera. Nothing on the site asks for a microphone or a location.
    { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];

  if (production) {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=31536000; includeSubDomains",
    });
  }

  return headers;
}

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders() }];
  },
  // The API runs separately; the browser talks to it through this origin so cookies stay same-site.
  async rewrites() {
    const api = process.env.API_ORIGIN ?? "http://127.0.0.1:8080";
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

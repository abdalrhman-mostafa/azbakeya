import { NextResponse, type NextRequest } from "next/server";
import { hasTranslation } from "@/lib/i18n/locales";

/**
 * The pages that only make sense with a session. They are not in robots.txt, because a page a
 * crawler is forbidden to fetch can never be told to leave the index; they carry the instruction on
 * the response instead, in both languages, at the bare path and under /en.
 */
const SESSION_ONLY = [
  "/dashboard",
  "/messages",
  "/notifications",
  "/profile",
  "/favorites",
  "/exchanges",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/sell",
  "/sell/photo",
  "/sell/bulk",
  "/admin",
];

function isSessionOnly(pathname: string): boolean {
  const bare = pathname.startsWith("/en/") ? pathname.slice(3) : pathname;
  return SESSION_ONLY.some((route) => bare === route || bare.startsWith(`${route}/`));
}

/**
 * Root locale routing:
 * - /ar and /ar/* -> 301 permanent redirect to / and /* (preserves query string & SEO equity).
 * - /en and /en/* -> internally rewritten to the English bare route tree with x-locale="en".
 * - Translated bare paths (/, /browse, /books/[id], ...) -> internally rewritten to /ar... with x-locale="ar".
 * - English-only paths (/admin, /dashboard/store, /sell/photo) -> pass through with x-locale="en".
 */
export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (pathname === "/ar" || pathname.startsWith("/ar/")) {
    const targetPath = pathname === "/ar" ? "/" : pathname.slice(3);
    const url = new URL(`${targetPath}${search}`, request.url);
    return NextResponse.redirect(url, 301);
  }

  if (pathname === "/en/admin" || pathname.startsWith("/en/admin/")) {
    const url = new URL(`/admin${search}`, request.url);
    return NextResponse.redirect(url, 301);
  }

  // The share card moved from a route handler to Next's opengraph-image convention. Previews that
  // WhatsApp and Facebook cached still ask for the old address, so it answers with a redirect
  // instead of a 404. It has to happen before the locale rewrite, which would send it to /ar.
  const legacyCard = /^(?:\/ar)?\/books\/([^/]+)\/og$/.exec(pathname);
  if (legacyCard) {
    return NextResponse.redirect(new URL(`/books/${legacyCard[1]}/opengraph-image${search}`, request.url), 301);
  }

  const headers = new Headers(request.headers);
  headers.set("x-pathname", pathname);

  if (pathname === "/en" || pathname.startsWith("/en/")) {
    const bare = pathname === "/en" ? "/" : pathname.slice(3);
    headers.set("x-locale", "en");
    const rewriteUrl = new URL(`${bare}${search}`, request.url);
    return withRobots(pathname, NextResponse.rewrite(rewriteUrl, { request: { headers } }));
  }

  // The printable QR is a file, not a page: it has no Arabic twin, and its language comes from the
  // ?locale= parameter. Under the /sellers/ prefix it would be rewritten into the Arabic tree, where
  // no route handler exists, and the download would answer 404.
  if (/^\/(?:en\/)?sellers\/[^/]+\/qr$/.test(pathname)) {
    headers.set("x-locale", "en");
    return withRobots(pathname, NextResponse.next({ request: { headers } }));
  }

  if (hasTranslation(pathname)) {
    headers.set("x-locale", "ar");
    const arTarget = pathname === "/" ? "/ar" : `/ar${pathname}`;
    const rewriteUrl = new URL(`${arTarget}${search}`, request.url);
    return withRobots(pathname, NextResponse.rewrite(rewriteUrl, { request: { headers } }));
  }

  headers.set("x-locale", "en");
  return withRobots(pathname, NextResponse.next({ request: { headers } }));
}

function withRobots(pathname: string, response: NextResponse): NextResponse {
  if (isSessionOnly(pathname)) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/|api/|fonts/|covers/|isbn/|healthz|favicon|icon|apple-icon|manifest|sitemap|robots|llms\\.txt).*)",
  ],
};

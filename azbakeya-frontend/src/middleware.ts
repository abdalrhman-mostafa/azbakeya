import { NextResponse, type NextRequest } from "next/server";
import { hasTranslation } from "@/lib/i18n/locales";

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

  const headers = new Headers(request.headers);
  headers.set("x-pathname", pathname);

  if (pathname === "/en" || pathname.startsWith("/en/")) {
    const bare = pathname === "/en" ? "/" : pathname.slice(3);
    headers.set("x-locale", "en");
    const rewriteUrl = new URL(`${bare}${search}`, request.url);
    return NextResponse.rewrite(rewriteUrl, { request: { headers } });
  }

  if (hasTranslation(pathname)) {
    headers.set("x-locale", "ar");
    const arTarget = pathname === "/" ? "/ar" : `/ar${pathname}`;
    const rewriteUrl = new URL(`${arTarget}${search}`, request.url);
    return NextResponse.rewrite(rewriteUrl, { request: { headers } });
  }

  headers.set("x-locale", "en");
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    "/((?!_next/|api/|fonts/|covers/|isbn/|healthz|favicon|icon|apple-icon|manifest|sitemap|robots|llms\\.txt|books/[^/]+/og).*)",
  ],
};

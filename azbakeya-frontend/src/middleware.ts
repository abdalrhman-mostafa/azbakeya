import { NextResponse, type NextRequest } from "next/server";

/**
 * The root layout is one layout for both languages, so it cannot see which page is being rendered.
 * This hands it the path, which is the only thing it needs to put the right lang and dir on <html>:
 * a document that says "en" on an Arabic page lays the header, the nav and the footer out left to
 * right, whatever the page body says.
 */
export function middleware(request: NextRequest) {
  // There is one moderation console and it is English: admin-only surfaces are not localized, so an
  // Arabic reader who reaches this path is sent to /admin rather than to a second, half-Arabic page.
  if (request.nextUrl.pathname === "/ar/admin") {
    return NextResponse.redirect(new URL("/admin", request.url));
  }

  const headers = new Headers(request.headers);
  headers.set("x-pathname", request.nextUrl.pathname);
  const response = NextResponse.next({ request: { headers } });

  // The pages that only make sense with a session are not in the sitemap and are not blocked in
  // robots.txt, because a page a crawler is forbidden to fetch can never be told to leave the
  // index. They carry the instruction on the response instead, which works in both languages.
  if (isSessionOnly(request.nextUrl.pathname)) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return response;
}

/** The routes behind a session: nothing there is a search result, in either language. */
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
  const bare = pathname.startsWith("/ar/") ? pathname.slice(3) : pathname;
  return SESSION_ONLY.some((route) => bare === route || bare.startsWith(`${route}/`));
}

export const config = {
  // Everything but the build output and the static assets: those are the same in both languages.
  matcher: ["/((?!_next/|fonts/|covers/|favicon|icon|apple-icon|manifest|sitemap|robots|llms\\.txt).*)"],
};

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
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Everything but the build output and the static assets: those are the same in both languages.
  matcher: ["/((?!_next/|fonts/|covers/|favicon|icon|apple-icon|manifest|sitemap|robots|llms\\.txt).*)"],
};

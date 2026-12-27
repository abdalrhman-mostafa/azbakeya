import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { hasTranslation } from "@/lib/i18n/locales";

/**
 * Counting a page view, on the server, so an ad blocker cannot delete it.
 *
 * The middleware sees every page request and no asset request (see the matcher below), which is
 * exactly the set a page view is. It fires one request at the API and does not wait for the answer:
 * `event.waitUntil` runs after the page is already on its way, and a failure there changes nothing a
 * reader sees.
 *
 * Nothing personal travels with it: the path without its query, the referrer's host and nothing more
 * of it, a random session id this sets once as a cookie and never joins to an account, and
 * mobile-or-desktop. The API drops anything that looks like a robot, and so does this.
 */
const SESSION_COOKIE = "azb_sid";
const BOT = /bot|crawl|spider|slurp|preview|headless|phantom|curl|wget|python-requests|httpclient|monitor|uptime|facebookexternalhit|whatsapp|telegram|discord|slack|lighthouse|pingdom/i;

function isBot(agent: string | null): boolean {
  return !agent || BOT.test(agent);
}

function deviceOf(agent: string | null): "mobile" | "desktop" {
  return /Mobi|Android|iPhone|iPod|iPad/i.test(agent ?? "") ? "mobile" : "desktop";
}

function referrerHost(value: string | null): string | null {
  if (!value) return null;
  try {
    const host = new URL(value).host.toLowerCase();
    if (host === "azbakeya.com" || host === "www.azbakeya.com" || host.startsWith("localhost")) return null;
    return host.slice(0, 120);
  } catch {
    return null;
  }
}

function recordView(request: NextRequest, event: NextFetchEvent, response: NextResponse, pathname: string): void {
  if (request.method !== "GET") return;
  // A redirect is not a page anybody read: it is the site sending them to one.
  if (response.status >= 300 && response.status < 400) return;
  if (pathname.startsWith("/admin")) return;
  if (request.headers.get("next-router-prefetch") || request.headers.get("purpose") === "prefetch") return;
  if ((request.headers.get("sec-purpose") ?? "").includes("prefetch")) return;
  // Next's router asks for a page's own path before anybody opens it: a prefetch from a link on the
  // page they are reading, or a navigation already handled inside the browser. Both arrive with
  // next-url (the page they came from) and often rsc, and neither is a page anybody opened - one
  // browse page with twenty links on it became twenty views. Only a document request is a page view.
  if (request.headers.get("next-url") || request.headers.get("rsc")) return;
  // A page is a document, and a document is what asks for HTML. A stylesheet, a script, a font, an
  // image and an API call each announce themselves in this header, so this one test covers all of
  // them without a list of names to keep extending - /fonts.css was being counted as a visit before.
  if (!(request.headers.get("accept") ?? "").includes("text/html")) return;

  const agent = request.headers.get("user-agent");
  if (isBot(agent)) return;

  let session = request.cookies.get(SESSION_COOKIE)?.value ?? null;
  if (!session || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(session)) {
    session = crypto.randomUUID();
    response.cookies.set(SESSION_COOKIE, session, {
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }

  const body = JSON.stringify({
    path: pathname,
    referrer: referrerHost(request.headers.get("referer")),
    session,
    device: deviceOf(agent),
  });

  // Straight to the API's own address, not through this server's /api rewrite. The rewrite is a
  // build-time constant and the browser never exercises it - Caddy sends /api/* to the API - so a
  // broken rewrite there is invisible until the day it is the only thing carrying a request.
  const target = new URL("/api/traffic/hit", process.env.API_ORIGIN ?? request.nextUrl.origin);

  event.waitUntil(
    fetch(target, {
      method: "POST",
      // The reader's own user agent travels with the beacon. Node's fetch sends none, and the API
      // reads the header to tell a reader from a robot and to tell a phone from a laptop - so
      // without this line every visit arrived looking like an anonymous server call and was dropped
      // as a robot, and every phone was counted as a desktop.
      headers: { "content-type": "application/json", "user-agent": agent ?? "" },
      body,
    })
      .then((answer) => {
        // A visit that cannot be counted is not worth a broken page, but it is worth a line in the
        // log: the first version of this swallowed the failure whole, and the site spent an evening
        // reporting zero readers while nobody could tell why.
        if (!answer.ok) console.error(`traffic beacon: ${target.href} answered ${answer.status}`);
      })
      .catch((cause: unknown) => {
        const message = cause instanceof Error ? cause.message : String(cause);
        console.error(`traffic beacon: ${target.href} failed: ${message}`);
      }),
  );
}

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
 * - English-only paths (/admin) -> pass through with x-locale="en".
 */
export function middleware(request: NextRequest, event: NextFetchEvent) {
  const response = route(request);
  recordView(request, event, response, request.nextUrl.pathname);
  return response;
}

function route(request: NextRequest): NextResponse {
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

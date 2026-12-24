/**
 * The two languages the site speaks, and where each one lives.
 *
 * Arabic is the site's own language and keeps the paths the site has always had; English sits on
 * its own prefix. Today Arabic is only on /ar and English is on the bare paths, and the root still
 * serves English: the default flips when the Arabic strings land, not before. DEFAULT_LOCALE is
 * already "ar" because it is what hreflang and the sitemap point at as x-default.
 */
export const LOCALES = ["ar", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "ar";

/** Where each language starts. English keeps the bare paths, so its prefix is empty. */
export const LOCALE_PREFIX: Record<Locale, string> = { ar: "/ar", en: "" };

export const DIRECTION: Record<Locale, "rtl" | "ltr"> = { ar: "rtl", en: "ltr" };
export const HTML_LANG: Record<Locale, string> = { ar: "ar", en: "en" };

/** The name of each language in that language, which is what the header switch shows. */
export const LOCALE_LABEL: Record<Locale, string> = { ar: "العربية", en: "English" };

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

/** The path a given language serves a route on. "/" in English is "/", in Arabic "/ar". */
export function localePath(locale: Locale, path = "/"): string {
  const prefix = LOCALE_PREFIX[locale];
  if (!prefix) return path;
  return path === "/" ? prefix : `${prefix}${path}`;
}

export function otherLocale(locale: Locale): Locale {
  return locale === "ar" ? "en" : "ar";
}

/** Strip a locale prefix off a pathname, so "/ar" and "/ar/browse" become "/" and "/browse". */
export function pathWithoutLocale(pathname: string): { locale: Locale; path: string } {
  for (const locale of LOCALES) {
    const prefix = LOCALE_PREFIX[locale];
    if (!prefix) continue;
    if (pathname === prefix) return { locale, path: "/" };
    if (pathname.startsWith(`${prefix}/`)) return { locale, path: pathname.slice(prefix.length) };
  }
  return { locale: "en", path: pathname };
}

/**
 * The routes that exist in both languages today. The header switch only appears on these, so it
 * never sends anyone to the same page in a language that page does not have yet.
 */
export const TRANSLATED_ROUTES = new Set([
  "/",
  "/ar",
  "/ar/browse",
  "/ar/sell",
  "/ar/favorites",
  "/ar/about",
  "/ar/azbakeya-book-market",
  "/ar/plans",
  "/ar/dashboard",
  "/ar/messages",
  "/ar/login",
  "/ar/forgot-password",
  "/ar/reset-password",
  "/ar/verify-email",
  "/ar/register",
  "/ar/register/complete",
  "/ar/sell/bulk",
  "/ar/exchanges",
  "/ar/notifications",
  "/ar/profile",
]);

/** Arabic routes that have an English twin under the bare path. */
export const TRANSLATED_PREFIXES = ["/ar/books/", "/ar/sellers/"];

/**
 * Where a link should point for a reader of this language. A route with an Arabic page goes to that
 * page; one without stays on the English page, so nothing in the Arabic chrome leads to a 404 and
 * nothing quietly takes the reader out of Arabic either.
 */
export function hrefFor(locale: Locale, path: string): string {
  if (locale !== "ar") return path;

  // A link to a section of a page is still a link to that page: the anchor is decided separately
  // from whether the page has an Arabic twin, and carried over when it does.
  // A query is part of the address too: the Arabic catalogue filtered by bookstores is the same
  // filter on the Arabic page, not a different page.
  const [beforeHash, hash] = path.split("#");
  const [bare, query] = beforeHash.split("?");
  const arabic = bare === "/" ? "/ar" : `/ar${bare}`;
  if (!hasTranslation(arabic)) return path;
  return `${arabic}${query ? `?${query}` : ""}${hash ? `#${hash}` : ""}`;
}

export function hasTranslation(pathname: string): boolean {
  // Both directions count: an English page whose Arabic twin exists can offer the switch, and
  // without that an English reader could reach the Arabic catalogue but never come back.
  const arabic = pathname.startsWith("/ar") ? pathname : `/ar${pathname === "/" ? "" : pathname}`;
  const english = pathname.startsWith("/ar/") ? pathname.slice(3) : pathname;
  return (
    TRANSLATED_ROUTES.has(arabic) ||
    TRANSLATED_ROUTES.has(english) ||
    TRANSLATED_PREFIXES.some((p) => arabic.startsWith(p) || english.startsWith(p.replace(/^\/ar/, "")))
  );
}

/**
 * The same page in the other language. A reader who switches language is reading a page, not
 * looking for a home page, so the switch has to land where they were.
 */
export function otherLocalePath(pathname: string): string {
  if (pathname === "/") return "/ar";
  if (pathname === "/ar") return "/";
  if (pathname.startsWith("/ar/")) return pathname.slice(3);
  return `/ar${pathname}`;
}

/** The catalogue's path in the language of the page you are on. */
export function browseBase(pathname: string): string {
  return pathname.startsWith("/ar") ? "/ar/browse" : "/browse";
}

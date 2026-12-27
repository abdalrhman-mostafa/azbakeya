/**
 * The two languages the site speaks, and where each one lives.
 *
 * Arabic is the site's default language and owns the bare paths (/, /browse, /books/[id], ...).
 * English sits under /en (/en, /en/browse, /en/books/[id], ...).
 * /ar and /ar/* are permanently redirected (301) to the bare paths in middleware.ts.
 */
export const LOCALES = ["ar", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "ar";

/** Arabic uses bare paths (""); English uses the "/en" prefix. */
export const LOCALE_PREFIX: Record<Locale, string> = { ar: "", en: "/en" };

export const DIRECTION: Record<Locale, "rtl" | "ltr"> = { ar: "rtl", en: "ltr" };
export const HTML_LANG: Record<Locale, string> = { ar: "ar", en: "en" };

/** The name of each language in that language, which is what the header switch shows. */
export const LOCALE_LABEL: Record<Locale, string> = { ar: "العربية", en: "English" };

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

/** The path a given language serves a route on. "/" in Arabic is "/", in English "/en". */
export function localePath(locale: Locale, path = "/"): string {
  const prefix = LOCALE_PREFIX[locale];
  if (!prefix) return path;
  return path === "/" ? prefix : `${prefix}${path}`;
}

export function otherLocale(locale: Locale): Locale {
  return locale === "ar" ? "en" : "ar";
}

/** Strip "/en" (or legacy "/ar") off a pathname, returning { locale, path }. */
export function pathWithoutLocale(pathname: string): { locale: Locale; path: string } {
  if (pathname === "/en") return { locale: "en", path: "/" };
  if (pathname.startsWith("/en/")) return { locale: "en", path: pathname.slice(3) };
  if (pathname === "/ar") return { locale: "ar", path: "/" };
  if (pathname.startsWith("/ar/")) return { locale: "ar", path: pathname.slice(3) };
  return { locale: "ar", path: pathname || "/" };
}

/**
 * The bare routes that exist in both Arabic (at bare path) and English (at /en/...).
 */
export const TRANSLATED_ROUTES = new Set([
  "/",
  "/browse",
  "/sell",
  "/favorites",
  "/about",
  "/azbakeya-book-market",
  "/plans",
  "/dashboard",
  "/dashboard/store",
  "/messages",
  "/login",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/register",
  "/register/complete",
  "/sell/bulk",
  "/sell/photo",
  "/exchanges",
  "/notifications",
  "/guide",
  "/profile",
  "/request",
  "/requests",
  "/reservations",
]);

/** Bare route prefixes that exist in both Arabic and English. */
export const TRANSLATED_PREFIXES = ["/books/", "/sellers/", "/s/"];

function isTranslatedBare(bare: string): boolean {
  return (
    TRANSLATED_ROUTES.has(bare) ||
    TRANSLATED_PREFIXES.some((prefix) => bare.startsWith(prefix))
  );
}

/**
 * Where a link should point for a reader of this language.
 * - Arabic (default) points to bare paths (/, /browse, /books/...).
 * - English points to /en/... for translated routes, and bare paths for English-only routes (/admin).
 */
export function hrefFor(locale: Locale, path: string): string {
  const [beforeHash, hash] = path.split("#");
  const [rawBare, query] = beforeHash.split("?");
  const bare = rawBare.startsWith("/ar/")
    ? rawBare.slice(3)
    : rawBare === "/ar"
      ? "/"
      : rawBare.startsWith("/en/")
        ? rawBare.slice(3)
        : rawBare === "/en"
          ? "/"
          : rawBare;

  const target =
    locale === "en" && isTranslatedBare(bare)
      ? bare === "/"
        ? "/en"
        : `/en${bare}`
      : bare;

  return `${target}${query ? `?${query}` : ""}${hash ? `#${hash}` : ""}`;
}

export function hasTranslation(pathname: string): boolean {
  const { path } = pathWithoutLocale(pathname);
  return isTranslatedBare(path);
}

/**
 * The same page in the other language:
 * - "/" <-> "/en"
 * - "/browse" <-> "/en/browse"
 */
export function otherLocalePath(pathname: string): string {
  const { locale, path } = pathWithoutLocale(pathname);
  if (locale === "en") return path;
  return path === "/" ? "/en" : `/en${path}`;
}

/** The catalogue's path in the language of the page you are on. */
export function browseBase(pathname: string): string {
  return pathname === "/en" || pathname.startsWith("/en/") ? "/en/browse" : "/browse";
}

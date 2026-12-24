/**
 * Where a page lives, per language.
 *
 * Arabic owns the bare paths and English sits under /en. The prefix is derived from the language
 * rather than passed in, because a caller that passed it wrongly produced links beginning with "//",
 * which a browser reads as a host name: tapping a book on the homepage went to books/<id> instead of
 * the listing. The join normalises the seam as well, so a base ending in a slash cannot do it again.
 */
export type Locale = "ar" | "en";

export function localePrefix(locale: Locale): string {
  return locale === "en" ? "/en" : "";
}

export function joinPath(base: string, path: string): string {
  const left = base.replace(/\/+$/, "");
  const right = path.startsWith("/") ? path : `/${path}`;
  return `${left}${right}`;
}

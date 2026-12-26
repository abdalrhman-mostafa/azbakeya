/**
 * The pages that own the whole screen, and so leave the site footer off.
 *
 * The conversation page is one: its composer sits on the bottom edge of the card, and the footer came
 * up underneath it, so a reader scrolled past the thread into the site's links. That was decided in
 * the layout from the request path, which is right on a full page load and wrong the moment a reader
 * navigates inside the app: the root layout is not rendered again, so the footer of the page they came
 * from stayed. The decision therefore has to be readable from the client too, from one function, so
 * both answers cannot drift apart.
 */

/** The bare path: no locale prefix, no query or hash, no trailing slash. */
export function barePath(pathname: string): string {
  const withoutQuery = pathname.split("?")[0].split("#")[0];
  const withoutLocale = withoutQuery.replace(/^\/en(?=\/|$)/, "") || "/";
  const withoutSlash = withoutLocale.replace(/\/+$/, "");
  return withoutSlash || "/";
}

/** True on the pages that own the screen and keep the footer off. */
export function ownsScreen(pathname: string): boolean {
  return barePath(pathname) === "/messages";
}

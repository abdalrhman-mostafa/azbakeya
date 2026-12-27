/**
 * The account type a person picked before leaving for Google.
 *
 * The register form asks "individual or bookshop" first, then sends them to Google, which comes
 * back on a different page - and that page used to ask again, because nothing carried the answer
 * across the round trip. A shop that answered "bookshop" and signed up with Google therefore landed
 * as an individual, never saw the store-name field, and ended up with no name and no address.
 *
 * The answer rides in a short-lived cookie: it has to survive a full page navigation to Google and
 * back, it belongs to this browser alone, and it is read once by the step that finishes the account
 * and then cleared. Nothing about it is secret and nothing is stored on the server.
 */

export const SIGNUP_TYPE_COOKIE = "azb_signup_type";

export type SignupType = "INDIVIDUAL" | "BOOKSTORE";

/** The two words the form uses, and the two the API uses, all answer the same question. */
export function normaliseSignupType(value: string | null | undefined): SignupType | null {
  if (!value) return null;
  const word = value.trim().toLowerCase();
  if (word === "bookstore" || word === "bookshop") return "BOOKSTORE";
  if (word === "individual") return "INDIVIDUAL";
  return null;
}

/** What the browser is told to keep: half an hour, this site, not readable by a script elsewhere. */
export function signupTypeCookie(type: SignupType): string {
  return `${SIGNUP_TYPE_COOKIE}=${type}; path=/; max-age=1800; samesite=lax`;
}

export function clearedSignupTypeCookie(): string {
  return `${SIGNUP_TYPE_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

/** Reads the answer out of a Cookie header, for the step that finishes the account. */
export function readSignupTypeCookie(cookieHeader: string | null | undefined): SignupType | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.split("=");
    if (name?.trim() === SIGNUP_TYPE_COOKIE) return normaliseSignupType(rest.join("="));
  }
  return null;
}

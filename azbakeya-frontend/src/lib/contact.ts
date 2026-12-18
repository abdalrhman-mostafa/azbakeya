/**
 * The two ways a buyer reaches a seller, and the one shape each link is built from.
 *
 * The API stores both values normalised (see ContactLinks on the backend and
 * 006_seller_contact.sql), but this file still normalises before building a link: a listing saved
 * before that change, or a value written by hand into the database, must never produce a link that
 * goes nowhere. Normalising is idempotent, so running it on an already-clean value changes nothing.
 */

const EGYPT = "20";

/** "+20 100 123 4567", "00201001234567", "01001234567" and "1001234567" all become "+201001234567". */
export function normaliseWhatsApp(raw: string | null | undefined): string | null {
  if (!raw) return null;

  let digits = raw.replace(/[^0-9]/g, "");
  if (!digits) return null;

  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0")) {
    if (digits.length === 11) digits = EGYPT + digits.slice(1);
  } else if (digits.length === 10 && digits.startsWith("1") && "0125".includes(digits[1])) {
    digits = EGYPT + digits;
  }

  if (!/^\+?[1-9][0-9]{7,14}$/.test(`+${digits}`)) return null;
  return `+${digits}`;
}

/** The wa.me link, with the message already written. Null when there is no usable number. */
export function whatsAppHref(
  raw: string | null | undefined,
  message?: string,
): string | null {
  const number = normaliseWhatsApp(raw);
  if (!number) return null;
  const digits = number.slice(1);
  return message
    ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
    : `https://wa.me/${digits}`;
}

const FACEBOOK_HOST = /^(www\.|m\.|web\.|mbasic\.)?(facebook\.com|fb\.com|fb\.me|m\.me)\//i;
const FACEBOOK_PATH = /^[A-Za-z0-9._%?=&/-]+$/;

/**
 * A full URL on facebook.com, fb.com, fb.me or m.me, "facebook.com/handle", "@handle" or a bare
 * handle all become one canonical "https://www.facebook.com/...". A link to another site returns
 * null rather than being rewritten into something that looks like Facebook. This mirrors
 * ContactLinks on the backend, so the form accepts the same shapes the API does.
 */
export function facebookHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!value) return null;

  let path: string;

  if (/^https?:\/\//i.test(value)) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    const host = url.hostname.toLowerCase();
    const isFacebook =
      host === "facebook.com" ||
      host === "www.facebook.com" ||
      host === "m.facebook.com" ||
      host === "web.facebook.com" ||
      host === "mbasic.facebook.com" ||
      host === "fb.com" ||
      host === "www.fb.com" ||
      host === "m.fb.com" ||
      host === "fb.me" ||
      host === "www.fb.me" ||
      host === "m.me";
    if (!isFacebook) return null;
    path = `${url.pathname}${url.search}`.replace(/^\/+/, "").replace(/\/+$/, "");
  } else if (FACEBOOK_HOST.test(value)) {
    path = value.replace(FACEBOOK_HOST, "").replace(/^@+/, "").replace(/^\/+|\/+$/g, "");
  } else {
    path = value.replace(/^@+/, "").replace(/^\/+|\/+$/g, "");
    // "example.com/something" is an address for another site, not a handle.
    if (path.includes(".") && /\.com(\/|$)/i.test(path.split("/")[0])) return null;
  }

  if (!path || path.length > 200 || !FACEBOOK_PATH.test(path)) return null;
  return `https://www.facebook.com/${path}`;
}

/** The message a buyer's WhatsApp button starts with: the book, the price, and nothing invented. */
export function contactMessage(sellerName: string, title: string, price: string | null): string {
  const priceLine = price ? `${price} EGP` : "an exchange";
  return `Hi ${sellerName}, I saw your listing for ${title} on Azbakeya (${priceLine}). Is it still available?`;
}

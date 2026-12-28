/**
 * The two ways a buyer reaches a seller, and the one shape each link is built from.
 *
 * The API stores both values normalised (see ContactLinks on the backend and
 * 006_seller_contact.sql), but this file still normalises before building a link: a listing saved
 * before that change, or a value written by hand into the database, must never produce a link that
 * goes nowhere. Normalising is idempotent, so running it on an already-clean value changes nothing.
 *
 * The number rules themselves live in lib/phone.ts, which the sign-up form uses too, so a number
 * saved from the sell form and one typed when the account was created are the same shape.
 */

import { normalisePhone } from "@/lib/phone";

/** "+20 100 123 4567", "00201001234567", "01001234567" and "1001234567" all become "+201001234567". */
export function normaliseWhatsApp(raw: string | null | undefined): string | null {
  return normalisePhone(raw);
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

const INSTAGRAM_HOST = /^(www\.|m\.)?instagram\.com\//i;
const INSTAGRAM_HANDLE = /^[A-Za-z0-9._]{1,30}$/;

/**
 * "nour", "@nour", "instagram.com/nour" and "https://www.instagram.com/nour/" all become one
 * canonical "https://www.instagram.com/nour". Instagram's own rule for a username is letters, digits,
 * dots and underscores up to thirty, so the same rule is the guard here. A value that names another
 * site returns null instead of being rewritten into an Instagram link that goes nowhere. This mirrors
 * ContactLinks.NormalizeInstagram on the backend.
 */
export function normaliseInstagram(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!value) return null;

  let handle: string;
  if (/^https?:\/\//i.test(value) || INSTAGRAM_HOST.test(value)) {
    const url = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== "instagram.com" && host !== "www.instagram.com" && host !== "m.instagram.com") {
      return null;
    }
    handle = decodeURIComponent(parsed.pathname).replace(/^\/+|\/+$/g, "");
    if (handle.includes("/")) return null;
  } else {
    handle = value.replace(/^@+/, "").replace(/^\/+|\/+$/g, "");
    // A bare value that looks like an address on another site is not a handle.
    if (/\.(com|net|org|me|io|co|eg|info|biz|app|dev|site|online|link|ly)$/i.test(handle)) return null;
  }

  if (!INSTAGRAM_HANDLE.test(handle)) return null;
  if (handle.startsWith(".") || handle.endsWith(".")) return null;
  return `https://www.instagram.com/${handle}`;
}

/** The link itself, or null when there is no usable handle. */
export function instagramHref(raw: string | null | undefined): string | null {
  return normaliseInstagram(raw);
}

const TIKTOK_HOST = /^(www\.|m\.)?tiktok\.com\//i;
const TIKTOK_HANDLE = /^[A-Za-z0-9._]{1,24}$/;

/**
 * "nour", "@nour", "tiktok.com/@nour" and the full link all become one canonical
 * "https://www.tiktok.com/@nour". A link to a video (vm.tiktok.com, /t/...) is refused rather than
 * turned into a profile that does not exist, and so is a value naming another site. This mirrors
 * ContactLinks.NormalizeTikTok on the backend.
 */
export function normaliseTikTok(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!value) return null;

  let handle: string;
  if (/^https?:\/\//i.test(value) || TIKTOK_HOST.test(value)) {
    const url = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== "tiktok.com" && host !== "www.tiktok.com" && host !== "m.tiktok.com") return null;
    const path = decodeURIComponent(parsed.pathname).replace(/^\/+|\/+$/g, "");
    if (!path.startsWith("@")) return null;
    handle = path.slice(1);
    if (handle.includes("/")) return null;
  } else {
    handle = value.replace(/^@+/, "").replace(/^\/+|\/+$/g, "");
    if (/\.(com|net|org|me|io|co|eg|info|biz|app|dev|site|online|link|ly)$/i.test(handle)) return null;
  }

  if (!TIKTOK_HANDLE.test(handle)) return null;
  return `https://www.tiktok.com/@${handle}`;
}

/** The TikTok link itself, or null when there is no usable handle. */
export function tiktokHref(raw: string | null | undefined): string | null {
  return normaliseTikTok(raw);
}

/** Long enough for a shop's address with a path; the API refuses anything longer. */
export const WEBSITE_MAX_LENGTH = 200;

const WEBSITE_HOST = /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/;
const WEBSITE_SHAPE = /^https:\/\/[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}([/?#]\S*)?$/;

/**
 * "yourshop.com", "www.yourshop.com" and "https://yourshop.com/" all become "https://yourshop.com".
 * An "http://" address is stored as https, which is what a browser tries first. Anything that is
 * not an address on a named host - a script, a mailto, a bare word, a credential in the URL - is
 * refused instead of being saved and rendered as a link. This mirrors ContactLinks.NormalizeWebsite.
 */
export function normaliseWebsite(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value) return null;
  if (value.length > WEBSITE_MAX_LENGTH * 2) return null;

  if (!value.includes("://")) value = `https://${value}`;

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port) return null;
  if (!WEBSITE_HOST.test(parsed.hostname)) return null;

  const path = `${parsed.pathname}${parsed.search}`.replace(/^\/+/, "");
  const canonical = `https://${parsed.hostname.toLowerCase()}${path ? `/${path}` : ""}`;
  return canonical.length <= WEBSITE_MAX_LENGTH && WEBSITE_SHAPE.test(canonical) ? canonical : null;
}

/** The site link itself, or null when there is no usable address. */
export function websiteHref(raw: string | null | undefined): string | null {
  return normaliseWebsite(raw);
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

/** The message a buyer's WhatsApp button starts with: follows the page locale, clean grammar. */
export function contactMessage(
  sellerName: string,
  title: string,
  price: string | null,
  locale: "ar" | "en" = "en",
): string {
  if (locale === "ar") {
    const priceLine = price ? `${price} ج.م` : "للتبادل فقط";
    const greeting = sellerName.trim() ? `مرحباً، أود التواصل مع ${sellerName}` : "مرحباً";
    return `${greeting} بخصوص إعلان كتاب «${title}» على أزبكية (${priceLine}). هل ما زال متاحاً؟`;
  }
  const priceLine = price ? `${price} EGP` : "an exchange";
  return `Hi ${sellerName}, I saw your listing for ${title} on Azbakeya (${priceLine}). Is it still available?`;
}

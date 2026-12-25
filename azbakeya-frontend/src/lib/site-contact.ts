/**
 * The site's own contact channels, and nothing invented.
 *
 * These were placeholders in the footer and on the about page: a wa.me link to a well-formed but
 * unrelated Egyptian mobile, and two example.azbakeya social accounts. A placeholder in a contact
 * link is worse than no link at all, because it looks real and sends a reader to a stranger.
 *
 * So every value comes from the environment, a channel is rendered only when it has a value, and a
 * value that is obviously an example is refused even if somebody sets it by mistake. With nothing
 * configured the footer row and the contact section simply are not there.
 *
 * Read at request time, which is why the layout is dynamic: a value set on the host appears on the
 * next page load instead of waiting for a rebuild.
 */

/** Anything that still smells like the placeholder it replaced. */
const PLACEHOLDER = /(^|\.)example\.(com|org|net|azbakeya)|201000000000|example\.azbakeya/i;

function usable(value: string | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  if (PLACEHOLDER.test(trimmed)) return null;
  return trimmed;
}

/** A WhatsApp number as wa.me wants it: digits only, country code first. */
function whatsAppHref(value: string): string | null {
  const digits = value.replace(/[^0-9]/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `https://wa.me/${digits}` : null;
}

/** A social profile from either a full link or a bare handle. */
function socialHref(value: string, host: string): string | null {
  if (/^https?:\/\//i.test(value)) return value;
  const handle = value.replace(/^@/, "").replace(/^\/+|\/+$/g, "");
  return handle ? `https://${host}/${handle}` : null;
}

export interface SiteContact {
  email: string | null;
  whatsapp: string | null;
  facebook: string | null;
  instagram: string | null;
}

export function siteContact(): SiteContact {
  const email = usable(process.env.CONTACT_EMAIL);
  const whatsapp = usable(process.env.CONTACT_WHATSAPP);
  const facebook = usable(process.env.CONTACT_FACEBOOK);
  const instagram = usable(process.env.CONTACT_INSTAGRAM);

  return {
    email: email && email.includes("@") ? email : null,
    whatsapp: whatsapp ? whatsAppHref(whatsapp) : null,
    facebook: facebook ? socialHref(facebook, "facebook.com") : null,
    instagram: instagram ? socialHref(instagram, "instagram.com") : null,
  };
}

/** Which channel a link is, so the page can name it in its own language. */
export type ChannelKind = "email" | "facebook" | "instagram" | "whatsapp";

export interface Channel {
  kind: ChannelKind;
  /** The channel's own name, for anywhere that has no dictionary: mail, logs, a plain list. */
  label: string;
  href: string;
}

/** The channels that exist, in the order the footer shows them. */
export function contactChannels(): Channel[] {
  const contact = siteContact();
  const channels: Channel[] = [];
  if (contact.facebook) channels.push({ kind: "facebook", label: "Facebook", href: contact.facebook });
  if (contact.instagram) channels.push({ kind: "instagram", label: "Instagram", href: contact.instagram });
  if (contact.whatsapp) channels.push({ kind: "whatsapp", label: "WhatsApp", href: contact.whatsapp });
  return channels;
}

/**
 * Every channel that exists, email first, for the places that list contact routes rather than
 * social icons. Same rule: a channel without a value is not in the list.
 */
export function allChannels(): Channel[] {
  const contact = siteContact();
  const channels: Channel[] = [];
  if (contact.email) channels.push({ kind: "email", label: contact.email, href: `mailto:${contact.email}` });
  channels.push(...contactChannels());
  return channels;
}

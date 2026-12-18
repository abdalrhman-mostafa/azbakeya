/**
 * The field rules for creating an account. These are a convenience: the API runs the same rules in
 * AuthValidator and is the one that decides, so a direct call to /api/auth/register gets the same
 * rejections. Every message here is the sentence the API would put beside the same field.
 */

/**
 * Addresses that exist to be thrown away. A seller who signs up with one can never receive the
 * confirmation link or a password reset, and the account is abandoned. This is a local list, not a
 * call to a third-party service, so it only catches the services people actually reach for.
 */
const DISPOSABLE_DOMAINS = new Set([
  "10minutemail.com",
  "20minutemail.com",
  "burnermail.io",
  "discard.email",
  "dispostable.com",
  "emailondeck.com",
  "fakeinbox.com",
  "getnada.com",
  "guerrillamail.biz",
  "guerrillamail.com",
  "guerrillamail.de",
  "guerrillamail.info",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamailblock.com",
  "inboxkitten.com",
  "maildrop.cc",
  "mailinator.com",
  "mailnesia.com",
  "mailsac.com",
  "mintemail.com",
  "moakt.com",
  "mohmal.com",
  "mytemp.email",
  "sharklasers.com",
  "spam4.me",
  "spamgourmet.com",
  "temp-mail.io",
  "temp-mail.org",
  "tempmail.com",
  "tempmailo.com",
  "throwawaymail.com",
  "trashmail.com",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
]);

/** Letters, marks, spaces, apostrophes, hyphens and the dot a name is actually written with. */
const NAME_SHAPE = /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u;

const EMAIL_LOCAL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;

/** The domain an address belongs to, lowercased, or null when there is no usable one. */
export function emailDomain(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at <= 0 || at === email.length - 1) return null;
  return email.slice(at + 1).toLowerCase();
}

/** True when the address is on a throwaway service, including one of its subdomains. */
export function isDisposableEmail(email: string): boolean {
  const domain = emailDomain(email);
  if (!domain) return false;
  if (DISPOSABLE_DOMAINS.has(domain)) return true;
  return domain.split(".").some((_, index, parts) => {
    const parent = parts.slice(index).join(".");
    return parent !== domain && DISPOSABLE_DOMAINS.has(parent);
  });
}

/** What is wrong with the address, or null when it could receive mail. */
export function emailProblem(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim();

  if (!value) return "Enter your email address.";
  if (value.length > 254) return "That email address is too long.";
  if (/\s/.test(value)) return "An email address cannot contain spaces.";

  const parts = value.split("@");
  if (parts.length !== 2) return "An email address has one @ in it, like you@example.com.";

  const [local, domain] = parts;
  if (!local || !domain) return "Enter the whole address, like you@example.com.";
  if (local.length > 64) return "The part before the @ is too long.";
  if (!EMAIL_LOCAL.test(local)) return "Check the part before the @ for a stray character.";

  const labels = domain.split(".");
  if (labels.length < 2) return "The address needs a domain, like example.com.";
  if (domain.length > 253) return "That email address is too long.";
  if (labels.some((label) => label.length === 0 || label.length > 63 || !DOMAIN_LABEL.test(label))) {
    return "Check the part after the @; it does not look like a domain.";
  }

  const tld = labels[labels.length - 1];
  if (!/^([A-Za-z]{2,}|xn--[A-Za-z0-9-]{2,})$/i.test(tld)) {
    return "Check the end of the address, like .com or .eg.";
  }

  if (isDisposableEmail(value)) {
    return "Use an address you keep. That one cannot receive our confirmation link.";
  }

  return null;
}

/** What is wrong with the name, or null when it looks like a person's or a store's name. */
export function nameProblem(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim();

  if (!value) return "Enter your full name.";
  if (value.length > 100) return "Use 100 characters or fewer.";
  if (!NAME_SHAPE.test(value)) return "Use letters and spaces; leave out numbers and symbols.";
  if ((value.match(/\p{L}/gu) ?? []).length < 2) return "Enter your full name.";

  return null;
}

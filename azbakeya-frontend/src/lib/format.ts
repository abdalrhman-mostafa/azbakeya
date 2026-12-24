import { count } from "./i18n/plural.ts";

export function formatEgp(value: number): string {
  return new Intl.NumberFormat("en-EG", {
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat("en-EG").format(value);
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * The date in Cairo, formatted the same on the server and in the browser.
 *
 * It used to read the UTC date, so anything published between midnight and 02:00 in Cairo carried
 * the previous day's date, and a listing created at 00:30 on the 21st said the 20th.
 *
 * The month name follows the reader's language, and the digits stay Latin in both: the interface
 * counts in Latin digits everywhere, and Arabic-Indic digits on one page would be the only place
 * they appear. `ar-EG-u-nu-latn` is what gives "21 ديسمبر 2026" rather than "٢١ ديسمبر ٢٠٢٦".
 */
export function formatDate(iso: string, locale: "ar" | "en" = "en"): string {
  const parts = new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    timeZone: "Africa/Cairo",
    day: "numeric",
    month: locale === "ar" ? "long" : "short",
    year: "numeric",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("year")}`;
}

// Eleven and above take the singular accusative: قبل 15 يومًا, not قبل 15 أيام.
const AR_DAYS = { one: "قبل يوم", two: "قبل يومين", few: "قبل {n} أيام", many: "قبل {n} يومًا" };
const AR_WEEKS = { one: "قبل أسبوع", two: "قبل أسبوعين", few: "قبل {n} أسابيع", many: "قبل {n} أسبوعًا" };
const AR_MONTHS = { one: "قبل شهر", two: "قبل شهرين", few: "قبل {n} أشهر", many: "قبل {n} شهرًا" };

/**
 * How long ago, in the reader's language. The Arabic phrase carries its own preposition, so it
 * stands alone: منذ does not sit in front of اليوم or أمس.
 */
export function relativeDays(iso: string, todayIso = todayInCairo(), locale = "en"): string {
  const then = new Date(iso).getTime();
  const now = new Date(todayIso).getTime();
  const days = Math.max(0, Math.round((now - then) / 86_400_000));
  const weeks = Math.floor(days / 7);
  const months = Math.floor(days / 30);
  if (locale === "ar") {
    if (days === 0) return "اليوم";
    if (days === 1) return "أمس";
    if (days < 7) return count(days, AR_DAYS);
    if (days < 30) return count(weeks, AR_WEEKS);
    return count(months, AR_MONTHS);
  }
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  if (days < 30) return `${weeks} week${weeks === 1 ? "" : "s"} ago`;
  return `${months} month${months === 1 ? "" : "s"} ago`;
}

/**
 * The time in Cairo, not in UTC.
 *
 * This used to read getUTCHours(), so every message, notification and bell row showed a time two
 * hours behind the clock on the wall, and because these components render on the server the wrong
 * string was in the HTML before hydration. Intl with an explicit time zone gives the same answer on
 * the server and in the browser, so there is nothing to hydrate differently.
 */
const CAIRO = "Africa/Cairo";

/**
 * A list of things in the reader's punctuation. Arabic uses ، between items, not the Latin comma,
 * and the separator is a character in the sentence rather than a fact about the data.
 */
export function joinList(items: (string | null | undefined)[], locale: string = "en"): string {
  return items.filter(Boolean).join(locale === "ar" ? "، " : ", ") as string;
}

export function formatTime(iso: string, locale: string = "en"): string {
  // en-US keeps the "11:05 PM" shape the site already had; en-GB would print "11:05 pm".
  // Arabic keeps Western digits, as the rest of the site does, and takes its own ص/م.
  const tag = locale === "ar" ? "ar-EG-u-nu-latn" : "en-US";
  return new Intl.DateTimeFormat(tag, {
    timeZone: CAIRO,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

/** Today's date in Cairo, as yyyy-mm-dd, so a day boundary is the reader's day boundary. */
export function todayInCairo(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: CAIRO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return parts;
}

/**
 * The Latin reading of an Arabic letter, one letter only. A reader on the English site whose account
 * is named in Arabic used to get Arabic initials in the header, which is the one place on the page
 * where the script has to match the language the reader chose. Two letters are all that is needed, so
 * this is a table and not a transliteration.
 */
const ARABIC_LATIN: Record<string, string> = {
  "ا": "A", "أ": "A", "إ": "E", "آ": "A", "ٱ": "A",
  "ب": "B", "ت": "T", "ث": "T", "ج": "J", "ح": "H", "خ": "K",
  "د": "D", "ذ": "D", "ر": "R", "ز": "Z", "س": "S", "ش": "S",
  "ص": "S", "ض": "D", "ط": "T", "ظ": "Z", "ع": "A", "غ": "G",
  "ف": "F", "ق": "Q", "ك": "K", "ل": "L", "م": "M", "ن": "N",
  "ه": "H", "و": "W", "ي": "Y", "ى": "A", "ة": "H", "ء": "A",
  "ئ": "A", "ؤ": "A",
};

/**
 * The initials of a name, in the script of the page. `locale` only matters for a name written in the
 * other script: an Arabic name on the English site reads in Latin letters, and a Latin name on the
 * Arabic site keeps its own letters rather than guessing at an Arabic spelling of it.
 */
export function initials(name: string, locale: string = "ar"): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => {
      const first = part[0] ?? "";
      if (locale === "en" && /[\u0600-\u06FF]/.test(first)) return ARABIC_LATIN[first] ?? first;
      return first.toUpperCase();
    })
    .join("");
}

export function isArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

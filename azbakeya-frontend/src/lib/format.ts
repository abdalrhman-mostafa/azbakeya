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
 */
export function formatDate(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("year")}`;
}

const AR_RELATIVE = {
  today: "اليوم",
  yesterday: "أمس",
  days: (n: number) => `قبل ${n} أيام`,
  weekOne: "قبل أسبوع",
  weekTwo: "قبل أسبوعين",
  weeks: (n: number) => `قبل ${n} أسابيع`,
  monthOne: "قبل شهر",
  monthTwo: "قبل شهرين",
  months: (n: number) => `قبل ${n} أشهر`,
};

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
    if (days === 0) return AR_RELATIVE.today;
    if (days === 1) return AR_RELATIVE.yesterday;
    if (days < 7) return AR_RELATIVE.days(days);
    if (days < 30) {
      if (weeks === 1) return AR_RELATIVE.weekOne;
      if (weeks === 2) return AR_RELATIVE.weekTwo;
      return AR_RELATIVE.weeks(weeks);
    }
    if (months === 1) return AR_RELATIVE.monthOne;
    if (months === 2) return AR_RELATIVE.monthTwo;
    return AR_RELATIVE.months(months);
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

export function formatTime(iso: string): string {
  // en-US keeps the "11:05 PM" shape the site already had; en-GB would print "11:05 pm".
  return new Intl.DateTimeFormat("en-US", {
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

export function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function isArabic(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

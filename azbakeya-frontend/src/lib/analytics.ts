/**
 * Google Analytics 4: the property, the rule that decides whether a visit is counted, and the fields
 * one page view carries.
 *
 * The rule is the one the site already applies to GoatCounter, kept in one place so a second tracker
 * cannot drift from it: the real domain only (not a preview, not localhost), never an admin page, and
 * never a browser driven by automation. That last one is what keeps our own noise out of his numbers:
 * the verification journeys open the live site in a real Chrome, every automation sets
 * `navigator.webdriver`, and a test visit must not look like a reader.
 *
 * A page view is sent by hand rather than by gtag's own first-load call, because the site is a
 * single-page app: the reader moves from the home page to a book without a document load, and a tag
 * that only counts the first document would report one view for a whole visit.
 */

export const SITE = "azbakeya.com";

/** The GA4 property behind the azbakeya.com stream. */
export const GA_MEASUREMENT_ID = "G-LKCY6F0FVJ";

export type PageViewContext = {
  hostname: string;
  /** `navigator.webdriver`: true in every automated browser, false in a reader's. */
  webdriver: boolean;
  /** The path as the reader sees it, so `/en/...` stays English. */
  pathname: string;
};

/** Whether this page view belongs in the numbers at all. */
export function countsPageView({ hostname, webdriver, pathname }: PageViewContext): boolean {
  if (hostname !== SITE) return false;
  if (webdriver) return false;
  return !pathname.startsWith("/admin");
}

export type PageViewFields = {
  page_location: string;
  page_path: string;
  page_title: string;
};

/**
 * What GA4 is told about the page. The path carries the language (`/en/browse` is the English
 * catalogue) and the query, so a search on the catalogue is a different page from the catalogue
 * itself, the way it is for the reader.
 */
export function pageViewFields(input: {
  pathname: string;
  search: string;
  href: string;
  title: string;
}): PageViewFields {
  return {
    page_location: input.href,
    page_path: `${input.pathname}${input.search}`,
    page_title: input.title,
  };
}

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

/** The events the site sends by hand, and what each one is allowed to carry. */
export type AnalyticsEvent =
  | "page_view"
  | "book_view"
  | "contact_seller_click"
  | "search"
  | "listing_published";

type Params = Record<string, string | number>;

// Until the tag is on the page and has read its config, an event has nowhere to go: gtag.js keeps
// the commands it finds in the queue when it loads, but an entry pushed into that array afterwards
// is not dispatched, which is how the first book_view and search went missing while the page view
// beside them arrived. So events wait here, in order, and are sent the moment the tag is ready.
let enabled = false;
let ready = false;
const pending: { event: AnalyticsEvent; params: Params }[] = [];

/** Called by the one component that owns the gate, and only when the gate passed. */
export function enableTracking(): void {
  enabled = true;
}

/**
 * One event, on the tag the layout loaded.
 *
 * Nothing is sent on a preview, an admin page or an automated browser: tracking is never enabled
 * there, so an event finds no tag to call and goes nowhere. A page sends an id, a channel, a search
 * term and a count. It never sends a phone number, the words of a message, or anything else that
 * belongs to a person.
 */
export function track(event: AnalyticsEvent, params: Params = {}): void {
  if (!enabled) return;
  if (ready && typeof window !== "undefined" && window.gtag) {
    window.gtag("event", event, params);
    return;
  }
  pending.push({ event, params });
}

/**
 * The tag has loaded: send what was waiting, in the order it happened.
 *
 * Not immediately, though. gtag.js accepts the page view as soon as it runs and quietly drops any
 * other event sent in that first moment: two events pushed in the same tick on load, and only the
 * page view arrived. It signals that it is ready by pushing `gtm.load` into its own queue, so the
 * queue is sent on that signal, or a second and a half later if the signal never comes.
 */
export function tagReady(): void {
  if (typeof window === "undefined") return;
  const started = Date.now();
  const loaded = () => (window.dataLayer ?? []).some((entry) => JSON.stringify(entry).includes("gtm.load"));
  const flush = () => {
    if (!window.gtag) return;
    ready = true;
    for (const item of pending.splice(0)) window.gtag("event", item.event, item.params);
  };
  const tick = () => {
    if (loaded() || Date.now() - started > 1500) {
      flush();
      return;
    }
    setTimeout(tick, 50);
  };
  tick();
}

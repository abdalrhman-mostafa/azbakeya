import { t } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";

/**
 * What a listing is called when its seller did not give it a title.
 *
 * The title is optional - a photo and a price are enough to publish - so nothing that prints a
 * listing may print an empty line or the word "null" in its place. Every surface that shows a
 * listing goes through this: the cards and rows, the book page and its structured data, the selling
 * queue, the admin console, the request basket and the share card.
 */
export function listingTitle(title: string | null | undefined, locale: Locale = "en"): string {
  const trimmed = title?.trim();
  return trimmed ? trimmed : t(locale, "book.untitled");
}

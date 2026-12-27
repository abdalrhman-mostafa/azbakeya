import Link from "next/link";
import { t } from "@/lib/i18n/dictionary";
import { hrefFor, type Locale } from "@/lib/i18n/locales";
import { cx } from "@/lib/ui";

/**
 * Search inside one shop, above its shelf.
 *
 * A shop with sixty-two books is a catalogue, and the site-wide search sends a reader who is already
 * standing in the right shop back out to the street. This one searches the shop and says so, so
 * nobody mistakes it for the search over everything.
 *
 * It is a plain form with a GET method: the answer is a page of its own, it works with no
 * JavaScript, it can be shared, and the API does the matching with the same title-and-author rule
 * the site's own search uses - no second behaviour to keep in step. The window is one page, so a
 * shop with sixty-two books never loads sixty-two.
 */
export function ShopSearch({
  action,
  query,
  shopTotal,
  matches,
  locale,
}: {
  action: string;
  query: string;
  /** Everything the shop has, so the box can stay out of the way when that is only a handful. */
  shopTotal: number;
  /** How many of them the current query matched. */
  matches: number;
  locale: Locale;
}) {
  const tr = (id: Parameters<typeof t>[1]) => t(locale, id);
  const searching = query.trim().length > 0;

  // The box is always here. It used to hide itself under eight books, on the reasoning that a small
  // shelf does not need searching - but an individual seller's page then had no box at all while a
  // bookshop's did, which reads as the page missing a thing the site has. Same box everywhere, and
  // the shop's size still decides nothing about it.

  return (
    <div className="mb-6 border border-rule bg-cream px-4 py-4 sm:px-5">
      <form method="get" action={action} role="search" className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label htmlFor="shop-search" className="text-[12px] font-semibold tracking-[0.08em] uppercase text-brown-2">
          {tr("shop.searchLabel")}
        </label>
        <input
          id="shop-search"
          name="q"
          type="search"
          defaultValue={query}
          placeholder={tr("shop.searchPlaceholder")}
          className="min-h-11 flex-1 border border-rule bg-white px-3 text-[14px] text-brown outline-none focus:border-brown"
        />
        <button type="submit" className="min-h-11 border border-brown bg-brown px-5 text-[13px] font-semibold text-cream transition-colors hover:bg-charcoal">
          {tr("shop.searchButton")}
        </button>
        {searching && (
          <Link href={action} className="flex min-h-11 items-center justify-center text-[13px] text-brown-2 underline decoration-rule underline-offset-4 hover:text-brown">
            {tr("shop.searchClear")}
          </Link>
        )}
      </form>

      {searching && (
        <p className={cx("mt-3 text-[13px]", matches === 0 ? "text-coral" : "text-brown-2")} aria-live="polite">
          {matches === 0
            ? tr("shop.searchEmpty").replace("{query}", query)
            : tr("shop.searchResults").replace("{n}", String(matches)).replace("{query}", query)}
        </p>
      )}
      {searching && matches === 0 && (
        <Link
          href={hrefFor(locale, `/browse?q=${encodeURIComponent(query)}`)}
          className="mt-2 inline-flex min-h-11 items-center text-[13px] font-medium text-brown underline decoration-rule underline-offset-4 hover:text-brown-2"
        >
          {tr("shop.searchSiteWide")}
        </Link>
      )}
    </div>
  );
}

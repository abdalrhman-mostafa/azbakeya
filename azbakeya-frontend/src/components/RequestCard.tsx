"use client";

import Link from "next/link";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { hrefFor } from "@/lib/i18n/locales";
import { cx } from "@/lib/ui";
import type { RequestBook } from "@/data/types";
import { listingTitle } from "@/lib/listing-title";

/**
 * A request for several books, as the thread shows it.
 *
 * The message behind it is a wall of text, and that is what the shop used to receive: books, prices
 * and links run together, and because the body is English with Arabic titles the bidi ordering put
 * the price before the book. This renders the same message as a card instead - one row per book, the
 * title first, the price after it, the whole row a link - so a seller on a phone can see how many
 * books there are and what they cost at a glance.
 *
 * Each row is laid out as two elements rather than one string, which is what keeps the title before
 * the price in both directions; the title carries dir="auto" so an Arabic book name reads right and
 * an English one reads left inside the same card.
 */
export function RequestCard({ books, mine }: { books: RequestBook[]; mine: boolean }) {
  const locale = useLocale();
  const tr = (id: Parameters<typeof t>[1]) => t(locale, id);

  return (
    <div className="min-w-0">
      <p className={cx("text-[12px] font-semibold tracking-[0.06em] uppercase", mine ? "text-white/80" : "text-brown-2")}>
        {tr("thread.request").replace("{n}", String(books.length))}
      </p>

      <ul className="mt-2 divide-y divide-black/10">
        {books.map((book) => (
          <li key={book.id}>
            <Link
              href={hrefFor(locale, `/books/${book.id}`)}
              className={cx(
                "flex items-baseline justify-between gap-3 py-2 transition-opacity hover:opacity-80",
                mine ? "text-white" : "text-brown",
              )}
            >
              <span dir="auto" className="min-w-0 text-[13.5px] font-medium leading-snug">
                {listingTitle(book.title, locale)}
              </span>
              {book.price && (
                <span dir="ltr" className="shrink-0 text-[12.5px] tabular-nums opacity-80">
                  {book.price}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>

      <p className={cx("mt-2 text-[12px] leading-relaxed", mine ? "text-white/80" : "text-brown-2")}>
        {tr("thread.requestFooter")}
      </p>
    </div>
  );
}

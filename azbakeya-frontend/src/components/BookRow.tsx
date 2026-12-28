import Link from "next/link";
import { BookCover } from "@/components/BookCover";
import type { BookListing } from "@/data/types";
import { t } from "@/lib/i18n/dictionary";
import { hrefFor } from "@/lib/i18n/locales";
import { useLocale } from "@/lib/i18n/use-locale";
import { CONDITION_WORD } from "@/lib/i18n/words";
import { listingTitle } from "@/lib/listing-title";

/**
 * One line of the catalogue index: a number column, a 2:3 thumbnail, title and author, condition,
 * and the price right-aligned in tabular figures. Rules, not cards, so forty of them read as a list
 * you scan down.
 *
 * On a phone the two desk columns fold into one footer line: a bordered condition tag, the
 * district, and the price right-aligned at 18px. Every row puts them in the same place, which is
 * what makes a list scannable; the price used to sit on a line of its own under the condition.
 */
export function BookRow({
  book,
  index,
  viewId,
  placeNames,
}: {
  book: BookListing;
  index?: number;
  /** The view-transition name, so the cover travels between the list and the grid. */
  viewId?: string;
  /** District names in the reader's language, when the catalogue stores one. */
  placeNames?: Map<string, string>;
}) {
  const locale = useLocale();
  const district = book.district
    ? (placeNames?.get(book.district) ?? book.district)
    : book.district;
  const swap = t(locale, "book.exchangeOnly");
  const condition = t(locale, CONDITION_WORD[book.condition]);
  const number = typeof index === "number" ? String(index + 1).padStart(3, "0") : "";
  const price =
    book.priceEgp === null ? (
      <p className="t-label text-brown-2">{swap}</p>
    ) : (
      <p className="t-price text-brown">
        {book.priceAsEntered}
        <span className="t-label ms-1 align-baseline text-muted">{t(locale, "unit.egp")}</span>
      </p>
    );

  const phonePrice =
    book.priceEgp === null ? (
      <p className="font-display text-[15px] font-semibold leading-none text-brown">{swap}</p>
    ) : (
      <p className="font-display text-[18px] font-semibold leading-none text-brown tabular-nums">
        {book.priceAsEntered}
        <span className="ms-1 align-baseline text-[9px] tracking-[0.14em] uppercase text-muted">
          {t(locale, "unit.egp")}
        </span>
      </p>
    );

  return (
    <Link href={hrefFor(locale, `/books/${book.id}`)} className="book-row group">
      <span className="t-index self-start pt-1">{number}</span>

      <div style={viewId ? { viewTransitionName: viewId } : undefined}>
        <BookCover
          tone={book.plateTone}
          title={listingTitle(book.title, locale)}
          titleAr={book.titleAr}
          author={book.author}
          authorAr={book.authorAr}
          coverUrl={book.coverUrl}
          isbn={book.isbn}
          size="sm"
        />
      </div>

      <div className="min-w-0">
        <p className="t-h3 text-brown">
          <span className="link-draw">{listingTitle(book.title, locale)}</span>
        </p>
        {/* A shop's name under the book's title. Text here rather than a link: the whole row is one
            link to the book, and an anchor inside an anchor is not markup a browser can be trusted
            with. The grid card and the book page link it to the shop. */}
        {book.sellerName && <p className="t-meta mt-0.5 truncate text-brown-2">{book.sellerName}</p>}
        <p className="t-meta mt-1 truncate text-muted">
          {book.author}
          {book.publisher ? ` · ${book.publisher}` : ""}
        </p>
        {/* The list is what a phone shows by default, so the marking lives here as well: one
            quiet line, never a badge that shouts. */}
        {book.promoted && <p className="t-label mt-1 text-muted">{t(locale, "book.promoted")}</p>}
        <div className="mt-2 flex items-baseline justify-between gap-2 md:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-[19px] shrink-0 items-center border border-rule-2 px-1.5 text-[9px] tracking-[0.13em] uppercase whitespace-nowrap text-brown-2">
              {condition}
            </span>
            {district && (
              <span className="truncate text-[10px] tracking-[0.1em] uppercase text-muted">
                {district}
              </span>
            )}
          </div>
          <div className="shrink-0">{phonePrice}</div>
        </div>
      </div>

      <p className="t-label hidden text-muted md:block">{condition}</p>

      <div className="hidden whitespace-nowrap text-end md:block">
        {price}
        <p className="t-label mt-1 truncate text-muted">{district}</p>
      </div>
    </Link>
  );
}

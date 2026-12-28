"use client";

import Link from "next/link";
import { BookCover } from "@/components/BookCover";
import { ConditionBadge } from "@/components/Badges";
import { FavoriteButton } from "@/components/FavoriteButton";
import type { BookListing } from "@/data/types";
import { cx } from "@/lib/ui";
import { useLocale } from "@/lib/i18n/use-locale";
import { t } from "@/lib/i18n/dictionary";
import { hrefFor } from "@/lib/i18n/locales";
import { SELLER_TYPE_WORD } from "@/lib/i18n/words";
import { listingTitle } from "@/lib/listing-title";

export function BookCard({
  book,
  variant = "grid",
  className,
  placeNames,
}: {
  book: BookListing;
  variant?: "grid" | "compact";
  className?: string;
  /** Place names in the reader's language, when the page knows them. */
  placeNames?: Map<string, string>;
}) {
  const locale = useLocale();
  const place = (name: string) => (name ? (placeNames?.get(name) ?? name) : name);
  const price =
    book.priceEgp === null ? t(locale, "card.exchange") : book.priceAsEntered;
  // The folio the listing was given, printed the way the book page prints it: one number for one
  // book, on the grid and on its own page, not a position in whatever order the grid happens to be in.
  const number =
    typeof book.catalogNo === "number" ? `No. ${String(book.catalogNo).padStart(4, "0")}` : null;

  if (variant === "compact") {
    return (
      <div
        className={cx(
          // min-w-0 because this used to be an anchor and is now a div: a grid cell's automatic
          // minimum is its content's, so a long title would push the row wider than the column it
          // sits in and the whole page sideways on a phone.
          "group flex min-w-0 items-center gap-4 border-b border-rule py-3 transition-colors duration-[140ms] ease-out hover:bg-cream-2",
          className,
        )}
      >
        <Link href={hrefFor(locale, `/books/${book.id}`)} className="shrink-0">
          <BookCover
            tone={book.plateTone}
            title={listingTitle(book.title, locale)}
            titleAr={book.titleAr}
            author={book.author}
            authorAr={book.authorAr}
            coverUrl={book.coverUrl}
            isbn={book.isbn}
            size="sm"
            className="w-20 shrink-0"
          />
        </Link>
        <div className="min-w-0 flex-1">
          <Link
            href={hrefFor(locale, `/books/${book.id}`)}
            className="block truncate font-display text-[15px] font-semibold text-brown"
          >
            {listingTitle(book.title, locale)}
          </Link>
          {/* The shop's name under the title, linked to the shop. The list view is the phone's
              default, so it is here as well as on the grid card. */}
          {book.sellerName && book.sellerSlug && (
            <Link
              href={hrefFor(locale, `/s/${book.sellerSlug}`)}
              className="block truncate text-[11px] text-brown-2 underline decoration-rule underline-offset-4 hover:text-brown"
            >
              {book.sellerName}
            </Link>
          )}
          <p className="truncate text-[11px] text-muted">{book.author}</p>
          <Link
            href={hrefFor(locale, `/books/${book.id}`)}
            className="mt-1 block font-display text-[13px] text-brown tabular-nums"
          >
            {price} {book.priceEgp === null ? "" : t(locale, "card.currency")}
          </Link>
          {/* The list view is the phone's default, so the marking has to be here too. */}
          {book.promoted && (
            <p className="mt-0.5 text-[9.5px] tracking-[0.06em] uppercase text-muted">
              Promoted
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <article
      className={cx(
        "group relative min-w-0 border-e border-rule pe-5 pb-5",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2 pt-3">
        <span className="lbl-brass tabular-nums">{number ?? ""}</span>
        <FavoriteButton listingId={book.id} title={listingTitle(book.title, locale)} />
      </div>

      <Link href={hrefFor(locale, `/books/${book.id}`)} className="block">
        <BookCover
          tone={book.plateTone}
          title={listingTitle(book.title, locale)}
          titleAr={book.titleAr}
          author={book.author}
          authorAr={book.authorAr}
          coverUrl={book.coverUrl}
          isbn={book.isbn}
          className="mt-1"
        />

        <h3 className="mt-3.5 font-display text-[17px] leading-[1.2] font-semibold break-words text-brown">
          {listingTitle(book.title, locale)}
        </h3>
        {book.titleAr && (
          <p
            dir="rtl"
            lang="ar"
            className="mt-1 font-arabic text-[15px] leading-snug text-brown-2"
          >
            {book.titleAr}
          </p>
        )}
      </Link>

      {/* The shop's name, under the book's title and linked to the shop's own page. Nothing here
          for an individual seller. A link of its own rather than one inside the book's: an anchor
          inside an anchor is not markup a browser can be trusted with. */}
      {book.sellerName && book.sellerSlug && (
        <Link
          href={hrefFor(locale, `/s/${book.sellerSlug}`)}
          className="mt-1 block max-w-full truncate text-[11.5px] text-brown-2 underline decoration-rule underline-offset-4 hover:text-brown"
        >
          {book.sellerName}
        </Link>
      )}

      <div>
        <p className="mt-1.5 text-[11px] break-words text-muted">{book.author}</p>

        <div className="mt-2.5 flex items-baseline justify-between gap-2 border-t border-rule pt-2">
          <p className="font-display text-[16px] leading-none text-brown tabular-nums">
            {price}
            {book.priceEgp !== null && (
              <span className="ms-1 text-[8.5px] tracking-[0.2em] uppercase text-muted">
                {t(locale, "card.currency")}
              </span>
            )}
          </p>
          <ConditionBadge condition={book.condition} />
        </div>

        <p className="mt-1.5 text-[9.5px] tracking-[0.06em] uppercase break-words text-muted">
          {[place(book.district), place(book.governorate), book.sellerType ? t(locale, SELLER_TYPE_WORD[book.sellerType]) : null].filter(Boolean).join(" · ")}
        </p>
        {/* Not a badge and not a colour of its own: one quiet line, so a promoted book is never
            mistaken for an ordinary one and never shouts over it either. */}
        {book.promoted && (
          <p className="mt-1 text-[9.5px] tracking-[0.06em] uppercase text-muted">
            Promoted
          </p>
        )}
      </div>
    </article>
  );
}

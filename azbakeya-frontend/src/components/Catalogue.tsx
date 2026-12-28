"use client";

import Link from "next/link";
import { BookCover } from "@/components/BookCover";
import { BookRow } from "@/components/BookRow";
import { CatalogueViewToggle, useCatalogueView } from "@/components/CatalogueView";
import type { BookListing, Condition } from "@/data/types";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { CONDITION_WORD } from "@/lib/i18n/words";
import { listingTitle } from "@/lib/listing-title";

/**
 * The catalogue, two ways. One control flips the same listings between the ruled rows and a cover
 * grid. The control itself lives in CatalogueView, because on a phone it sits on the count line
 * above and not in a row of its own here.
 */
export function Catalogue({
  books,
  startIndex,
  placeNames,
}: {
  books: BookListing[];
  startIndex: number;
  /** District names in the reader's language, when the catalogue stores one. */
  placeNames?: Map<string, string>;
}) {
  const { view } = useCatalogueView();
  const locale = useLocale();
  const base = locale === "en" ? "/en" : "";
  const prefix = base.replace(/\/+$/, "");
  const swap = t(locale, "book.exchangeOnly");
  const conditionWord = (condition: Condition) => t(locale, CONDITION_WORD[condition]);

  return (
    <div>
      <CatalogueViewToggle />

      {view === "list" ? (
        <>
          <div className="row-head t-label text-muted">
            <span>№</span>
            <span aria-hidden="true" />
            <span>{t(locale, "catalogue.title")}</span>
            <span className="hidden md:block">{t(locale, "catalogue.condition")}</span>
            <span className="hidden text-right md:block">{t(locale, "catalogue.price")}</span>
          </div>
          {books.map((book, index) => (
            <BookRow
              key={book.id}
              book={book}
              index={startIndex + index}
              viewId={`cover-${book.id}`}
              placeNames={placeNames}
            />
          ))}
        </>
      ) : (
        <ul className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 lg:grid-cols-4">
          {books.map((book, index) => (
            <li key={book.id} className="flex">
              <Link href={`${prefix}/books/${book.id}`} className="group flex w-full flex-col">
                <div style={{ viewTransitionName: `cover-${book.id}` }}>
                  <BookCover
                    tone={book.plateTone}
                    title={listingTitle(book.title, locale)}
                    titleAr={book.titleAr}
                    author={book.author}
                    authorAr={book.authorAr}
                    coverUrl={book.coverUrl}
                    isbn={book.isbn}
                    size="md"
                    action
                  />
                </div>
                <p className="t-index mt-3 block">
                  {typeof book.catalogNo === "number"
                    ? `No. ${String(book.catalogNo).padStart(4, "0")}`
                    : ""}
                </p>
                <p className="t-h3 mt-1 text-brown">
                  <span className="link-draw">{listingTitle(book.title, locale)}</span>
                </p>
                <p className="t-meta mt-1 truncate text-muted">{book.author}</p>
                {book.promoted && <p className="t-label mt-1 text-muted">{t(locale, "book.promoted")}</p>}
                <div className="mt-auto flex items-baseline justify-between gap-2 border-t border-rule pt-2">
                  {book.priceEgp === null ? (
                    <p className="t-label text-brown-2">{swap}</p>
                  ) : (
                    <p className="t-price text-brown">
                      {book.priceAsEntered}
                      <span className="t-label ml-1 align-baseline text-muted">{t(locale, "unit.egp")}</span>
                    </p>
                  )}
                  <p className="t-label text-muted">{conditionWord(book.condition)}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

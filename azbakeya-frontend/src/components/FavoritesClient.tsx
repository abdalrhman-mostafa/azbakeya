"use client";

import Link from "next/link";
import { useFavorites } from "@/components/favorites-store";
import { BookCover } from "@/components/BookCover";
import { joinList } from "@/lib/format";
import { ConditionBadge, StatusBadge } from "@/components/Badges";
import { HeartIcon, MapPinIcon } from "@/components/icons";
import type { BookListing } from "@/data/types";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { hrefFor } from "@/lib/i18n/locales";
import { LISTING_STATUS_WORD } from "@/lib/i18n/words";
import { listingTitle } from "@/lib/listing-title";

export function FavoritesClient({
  books,
  placeNames,
}: {
  books: BookListing[];
  /** Place names in the reader's language, when the page knows them. */
  placeNames?: Map<string, string>;
}) {
  const { ids, remove } = useFavorites();
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const saved = ids
    .map((id) => books.find((book) => book.id === id))
    .filter((book): book is BookListing => Boolean(book));

  if (saved.length === 0) {
    return (
      <div className="rounded-none bg-oatmeal px-6 py-14 text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-none bg-cream-2 text-coral">
          <HeartIcon size={22} />
        </span>
        <h2 className="mt-4 text-[19px] font-bold text-charcoal">
          {tr("empty.favoritesTitle")}
        </h2>
        <p className="mx-auto mt-2 max-w-sm text-[13.5px] leading-relaxed text-taupe">
          {tr("empty.favoritesBody")}
        </p>
        <Link
          href={hrefFor(locale, "/browse")}
          className={cx(pillBase, pillSize.md, pill.coral, "mt-6")}
        >
          {tr("nav.browse")}
        </Link>
      </div>
    );
  }

  return (
    <ul className="space-y-2.5">
      {saved.map((book) => {
        const available = book.status === "Active";
        return (
          <li
            key={book.id}
            className="rounded-none bg-white p-4 border border-rule"
          >
            <div className="flex items-start gap-4">
              <BookCover
                tone={book.plateTone}
                title={listingTitle(book.title, locale)}
                titleAr={book.titleAr}
                author={book.author}
                authorAr={book.authorAr}
                coverUrl={book.coverUrl}
                isbn={book.isbn}
                size="sm"
                className="w-16 shrink-0"
              />

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={hrefFor(locale, `/books/${book.id}`)}
                    className="truncate text-[14.5px] font-semibold text-charcoal hover:underline"
                  >
                    {listingTitle(book.title, locale)}
                  </Link>
                  {!available && <StatusBadge status={book.status} />}
                </div>
                <p className="mt-0.5 truncate text-[12.5px] text-author">
                  {book.author}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <ConditionBadge condition={book.condition} />
                  <span className="text-[13.5px] font-semibold text-charcoal tabular-nums">
                    {book.priceEgp === null
                      ? tr("book.exchangeOnly")
                      : `${book.priceAsEntered} ${tr("unit.egp")}`}
                  </span>
                </div>
                <p className="mt-1.5 flex items-center gap-1 text-[12px] text-taupe">
                  <MapPinIcon size={13} />
                  {joinList([book.district, book.governorate].map((place) => (place ? placeNames?.get(place) ?? place : null)), locale)}
                </p>
                {!available && (
                  <p className="mt-2 text-[12px] font-medium text-coral">
                    {/* The status word is the dictionary's, and only English lowercases it into a
                        sentence: Arabic has no case, and an English word inside this line was the
                        "sold" that appeared in the middle of an Arabic sentence. */}
                    {tr("fav.gone").replace(
                      "{status}",
                      locale === "ar"
                        ? tr(LISTING_STATUS_WORD[book.status])
                        : tr(LISTING_STATUS_WORD[book.status]).toLowerCase(),
                    )}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-sand/60 pt-3">
              {available ? (
                <Link
                  href={hrefFor(locale, `/books/${book.id}`)}
                  className={cx(pillBase, pillSize.sm, pill.gradient)}
                >
                  {tr("listing.contactSeller")}
                </Link>
              ) : (
                <Link
                  href={hrefFor(locale, "/browse")}
                  className={cx(pillBase, pillSize.sm, pill.oatmeal)}
                >
                  {tr("book.findSimilar")}
                </Link>
              )}
              <button
                type="button"
                onClick={() => remove(book.id)}
                className={cx(
                  pillBase,
                  pillSize.sm,
                  "ml-auto text-coral hover:bg-coral/10",
                )}
              >
                <HeartIcon size={14} filled />
                {locale === "ar" ? tr("fav.remove") : "Remove from Favorites"}
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

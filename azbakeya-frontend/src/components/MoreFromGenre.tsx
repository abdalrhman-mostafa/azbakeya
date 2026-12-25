import Link from "next/link";
import { BookCard } from "@/components/BookCard";
import { liveListings } from "@/lib/live";
import { t } from "@/lib/i18n/dictionary";
import { hrefFor, type Locale } from "@/lib/i18n/locales";

/**
 * The way out of a book page.
 *
 * The page used to end at the seller card and then the footer, so a reader who did not want this
 * copy had nowhere to go but Back. This is the rest of the same category: four copies in the
 * compact rows the catalogue already uses, and one link into the category itself.
 *
 * It renders nothing when the genre is unknown or the shelf holds nothing else, so the page never
 * ends on an empty heading.
 */
export async function MoreFromGenre({
  locale,
  genre,
  genreId,
  genreName,
  currentId,
  placeNames,
}: {
  locale: Locale;
  /** The genre as the catalogue spells it, which is what a browse link filters by. */
  genre: string;
  /** The genre's id, when the page resolved one. Without it there is nothing to ask the API for. */
  genreId?: number;
  /** The genre's name in the reader's language, for the heading. */
  genreName: string;
  currentId: string;
  placeNames?: Map<string, string>;
}) {
  if (!genreId) return null;

  const { listings } = await liveListings(`genreId=${genreId}&pageSize=12`);
  const others = listings.filter((book) => book.id !== currentId).slice(0, 4);
  if (others.length === 0) return null;

  return (
    <section className="mt-14 border-t border-rule-2 pt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="t-h2 text-brown">
          {t(locale, "book.moreInGenre").replace("{genre}", genreName)}
        </h2>
        <Link
          href={hrefFor(locale, `/browse?genre=${encodeURIComponent(genre)}`)}
          className="t-label inline-flex h-9 items-center border-b border-rule-2 text-brown-2 transition-colors duration-[140ms] hover:border-brown hover:text-brown"
        >
          {t(locale, "book.seeGenre")}
        </Link>
      </div>
      <div className="mt-4 grid gap-x-8 sm:grid-cols-2">
        {others.map((book) => (
          <BookCard key={book.id} book={book} variant="compact" placeNames={placeNames} />
        ))}
      </div>
    </section>
  );
}

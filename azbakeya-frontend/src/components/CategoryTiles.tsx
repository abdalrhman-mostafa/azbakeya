import Link from "next/link";
import type { ApiGenre } from "@/lib/live";
import { cx } from "@/lib/ui";
import { joinPath, localePrefix, type Locale } from "@/lib/paths";

/**
 * The index strip: the genres the database actually has, with the live count of active listings in
 * each. The list comes from GET /api/genres, so a new genre is a migration and nothing else.
 *
 * Two shapes, one taxonomy. A desk gets the ruled table of the first fifteen genres with the rest
 * behind one link. A phone gets one scrolling row of chips, because fifteen table rows is a full
 * screen of categories before the first book; the chips lead with the genres that actually hold
 * stock so the row never opens on empty shelves, and the count of what is left links to the rest.
 */
const SHOWN = 15;
const PHONE_SHOWN = 6;

export function CategoryTiles({
  active,
  genres,
  counts,
  total,
  ariaLabel = "Browse by category",
  allLabel = "All categories",
  moreTemplate = "+ {n} more",
  nameLang = "en",
  locale,
}: {
  active?: string;
  genres: ApiGenre[];
  counts?: Map<number, number>;
  /** The catalogue's total, for the phone row's leading chip. Omitted where it is not known. */
  total?: number;
  ariaLabel?: string;
  allLabel?: string;
  /** The "and N more" control, with {n} where the number goes. Arabic is a phrase, not a sign. */
  moreTemplate?: string;
  /** Which of the API's two names a genre is shown by. */
  nameLang?: "en" | "ar";
  /** The language the strip is rendered in. It decides the link prefix, and it cannot be a path. */
  locale: Locale;
}) {
  // Same rule as the shelf: the prefix comes from the language, not from a caller.
  const prefix = localePrefix(locale);
  const countOf = (genre: ApiGenre) => counts?.get(genre.id) ?? 0;

  // A genre with nothing on the shelf is not a way into the catalogue: it is a link to an empty
  // page, and a desk row of them is a whole row of dead ends. The strip offers the genres that hold
  // stock, and keeps the whole taxonomy only when nothing is stocked at all (an empty catalogue, or
  // counts the API did not answer), so the page never loses its index.
  const stocked = counts ? genres.filter((genre) => countOf(genre) > 0) : genres;
  const listed = stocked.length > 0 ? stocked : genres;

  const shown = listed.slice(0, SHOWN);
  const hidden = listed.length - shown.length;
  const phoneShown = listed.slice(0, PHONE_SHOWN);
  const phoneHidden = listed.length - phoneShown.length;

  return (
    <nav aria-label={ariaLabel} className="border-y border-rule-2">
      {/* the phone: one scrolling row, the first books a screen sooner */}
      <ul className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-3 [mask-image:linear-gradient(to_right,#000_90%,transparent_100%)] sm:hidden">
        <li className="shrink-0">
          <Link
            href={joinPath(prefix, "/browse")}
            className="inline-flex h-8 items-center gap-2 border border-brown bg-brown px-2.5 text-[10px] tracking-[0.13em] uppercase text-cream-2"
          >
            {allLabel}
            {typeof total === "number" && (
              <span className="font-display text-[12px] font-semibold tracking-normal text-rule">
                {total}
              </span>
            )}
          </Link>
        </li>
        {phoneShown.map((genre) => {
          const isActive = active === genre.nameEn;
          return (
            <li key={genre.id} className="shrink-0">
              <Link
                href={
                  isActive ? `${joinPath(prefix, "/browse")}` : `${joinPath(prefix, "/browse")}?genre=${encodeURIComponent(genre.nameEn)}`
                }
                aria-current={isActive ? "true" : undefined}
                className={cx(
                  "inline-flex h-8 items-center gap-2 border px-2.5 text-[10px] tracking-[0.13em] uppercase whitespace-nowrap",
                  isActive
                    ? "border-brown bg-brown text-cream-2"
                    : "border-rule-2 bg-cream-2 text-brown-2",
                )}
              >
                {nameLang === "ar" ? genre.nameAr || genre.nameEn : genre.nameEn}
                <span
                  className={cx(
                    "font-display text-[12px] font-semibold tracking-normal",
                    isActive ? "text-rule" : "text-muted",
                  )}
                >
                  {countOf(genre)}
                </span>
              </Link>
            </li>
          );
        })}
        {phoneHidden > 0 && (
          <li className="shrink-0">
            <Link
              href={joinPath(prefix, "/browse")}
              className="inline-flex h-8 items-center px-2.5 text-[10px] tracking-[0.13em] uppercase whitespace-nowrap text-muted"
            >
              {moreTemplate.replace("{n}", String(phoneHidden))}
            </Link>
          </li>
        )}
      </ul>

      {/* the desk: the ruled table, unchanged */}
      {/* The desk table takes the width of what it shows. It used to be a fixed five columns, which
          left a hole and stretched every cell once the strip began offering only genres with stock. */}
      <ul
        className="hidden sm:grid"
        style={{ gridTemplateColumns: `repeat(${Math.min(Math.max(shown.length, 1), 5)}, minmax(0, 1fr))` }}
      >
        {shown.map((genre) => {
          const isActive = active === genre.nameEn;
          return (
            <li key={genre.id} className="border-r border-b border-rule last:border-r-0">
              <Link
                href={
                  isActive ? `${joinPath(prefix, "/browse")}` : `${joinPath(prefix, "/browse")}?genre=${encodeURIComponent(genre.nameEn)}`
                }
                aria-current={isActive ? "true" : undefined}
                className={cx(
                  "flex h-11 items-center justify-between px-3.5 text-[10px] tracking-[0.14em] uppercase transition-colors duration-[140ms] ease-out",
                  isActive ? "bg-brown text-cream-2" : "text-brown-2 hover:bg-cream-2",
                )}
              >
                <span className="truncate">{nameLang === "ar" ? genre.nameAr || genre.nameEn : genre.nameEn}</span>
                <span
                  className={cx(
                    "ml-2 font-display text-[12px] tabular-nums",
                    isActive ? "text-cream-2" : "text-muted",
                  )}
                >
                  {counts?.get(genre.id) ?? 0}
                </span>
              </Link>
            </li>
          );
        })}
        {hidden > 0 && (
          <li className="border-b border-rule">
            <Link
              href={joinPath(prefix, "/browse")}
              className="flex h-11 items-center justify-between px-3.5 text-[10px] tracking-[0.14em] uppercase text-muted transition-colors duration-[140ms] ease-out hover:bg-cream-2 hover:text-brown"
            >
              <span className="truncate">{allLabel}</span>
              <span className="ml-2 font-display text-[12px] tabular-nums">{moreTemplate.replace("{n}", String(hidden))}</span>
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
}

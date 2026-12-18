import Link from "next/link";
import type { ApiGenre } from "@/lib/live";
import { cx } from "@/lib/ui";

/**
 * The index strip: the genres the database actually has, with the live count of active listings in
 * each. The list comes from GET /api/genres, so a new genre is a migration and nothing else; the
 * strip shows the first fifteen and a link to the rest rather than a wall of empty categories.
 */
const SHOWN = 15;

export function CategoryTiles({
  active,
  genres,
  counts,
}: {
  active?: string;
  genres: ApiGenre[];
  counts?: Map<number, number>;
}) {
  const shown = genres.slice(0, SHOWN);
  const hidden = genres.length - shown.length;

  return (
    <nav aria-label="Browse by category" className="border-y border-rule-2">
      <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
        {shown.map((genre) => {
          const isActive = active === genre.nameEn;
          return (
            <li key={genre.id} className="border-r border-b border-rule last:border-r-0">
              <Link
                href={
                  isActive ? "/browse" : `/browse?genre=${encodeURIComponent(genre.nameEn)}`
                }
                aria-current={isActive ? "true" : undefined}
                className={cx(
                  "flex h-11 items-center justify-between px-3.5 text-[10px] tracking-[0.14em] uppercase transition-colors duration-[140ms] ease-out",
                  isActive ? "bg-brown text-cream-2" : "text-brown-2 hover:bg-cream-2",
                )}
              >
                <span className="truncate">{genre.nameEn}</span>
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
              href="/browse"
              className="flex h-11 items-center justify-between px-3.5 text-[10px] tracking-[0.14em] uppercase text-muted transition-colors duration-[140ms] ease-out hover:bg-cream-2 hover:text-brown"
            >
              <span className="truncate">All categories</span>
              <span className="ml-2 font-display text-[12px] tabular-nums">{hidden} more</span>
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
}

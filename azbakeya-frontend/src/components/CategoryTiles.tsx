import Link from "next/link";
import { ACTIVE_BOOKS } from "@/data/books";
import type { Genre } from "@/data/types";
import { cx } from "@/lib/ui";

const GENRES: { name: Genre; label: string }[] = [
  { name: "Fiction", label: "Fiction" },
  { name: "Education", label: "Education" },
  { name: "History", label: "History" },
  { name: "Science", label: "Science" },
  { name: "Self-Development", label: "Self-dev" },
  { name: "Children", label: "Children" },
  { name: "Other", label: "Other" },
];

/** The index strip: every category with its live count. */
export function CategoryTiles({ active }: { active?: string }) {
  const counts = GENRES.reduce<Record<string, number>>((acc, genre) => {
    acc[genre.name] = ACTIVE_BOOKS.filter((book) => book.genre === genre.name).length;
    return acc;
  }, {});

  return (
    <nav aria-label="Browse by category" className="border-y border-rule-2">
      <ul className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7">
        {GENRES.map((genre) => {
          const isActive = active === genre.name;
          return (
            <li key={genre.name} className="border-r border-rule last:border-r-0">
              <Link
                href={
                  isActive ? "/browse" : `/browse?genre=${encodeURIComponent(genre.name)}`
                }
                aria-current={isActive ? "true" : undefined}
                className={cx(
                  "flex h-11 items-center justify-between px-3.5 text-[10px] tracking-[0.14em] uppercase transition-colors duration-[140ms] ease-out",
                  isActive
                    ? "bg-brown text-cream-2"
                    : "text-brown-2 hover:bg-cream-2",
                )}
              >
                <span className="truncate">{genre.label}</span>
                <span
                  className={cx(
                    "ml-2 font-display text-[12px] tabular-nums",
                    isActive ? "text-cream-2" : "text-muted",
                  )}
                >
                  {counts[genre.name]}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

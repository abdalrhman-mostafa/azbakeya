"use client";

import { useFavorites } from "@/components/favorites-store";
import { HeartIcon } from "@/components/icons";
import { cx } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";

/**
 * The heart: an outline and a filled heart share one grid cell, so saving swaps one for the other
 * without the button moving. The outline shrinks and blurs out, the filled heart springs back to
 * size, 200ms on the one spring curve this site allows. Nothing happens at all when the reader has
 * asked for reduced motion.
 */
export function FavoriteButton({
  listingId,
  title,
  className,
  variant = "circle",
}: {
  listingId: string;
  title: string;
  className?: string;
  variant?: "circle" | "pill";
}) {
  const { isFavorite, toggle } = useFavorites();
  const locale = useLocale();
  const active = isFavorite(listingId);

  const heart = (
    <span
      className={cx("icon-swap", active ? "text-accent" : variant === "pill" ? "text-muted" : "")}
      data-state={active ? "on" : "off"}
      aria-hidden="true"
    >
      <span data-icon="off" className="block">
        <HeartIcon size={15} />
      </span>
      <span data-icon="on" className="block">
        <HeartIcon size={15} filled />
      </span>
    </span>
  );

  if (variant === "pill") {
    return (
      <button
        type="button"
        onClick={() => toggle(listingId)}
        aria-pressed={active}
        className={cx(
          "inline-flex h-12 items-center justify-center gap-2.5 border border-rule-2 px-6 text-[10px] font-medium tracking-[0.2em] uppercase text-brown-2 transition-colors duration-[140ms] ease-out hover:border-brown hover:text-brown",
          className,
        )}
      >
        {heart}
        {active ? t(locale, "fav.saved") : t(locale, "fav.add")}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => toggle(listingId)}
      aria-pressed={active}
      aria-label={active ? `Remove ${title} from favorites` : `Save ${title} to favorites`}
      className={cx(
        "flex size-11 items-center justify-center text-muted transition-colors duration-[140ms] ease-out hover:text-brown",
        className,
      )}
    >
      {heart}
    </button>
  );
}

/**
 * The favourite count beside the heart on a book page.
 *
 * The number used to come straight from the server-rendered listing, so saving a book flipped the
 * heart and left the count behind until a reload. This starts from the server's number and moves by
 * the difference between what the account had when the page loaded and what it has now, so it is
 * right before the favourites arrive, after they arrive, and after a toggle.
 */
export function FavoriteCount({ listingId, base }: { listingId: string; base: number }) {
  const { isFavorite, initialIds, ready } = useFavorites();
  const delta = ready
    ? Number(isFavorite(listingId)) - Number(initialIds.includes(listingId))
    : 0;

  return <>{Math.max(0, base + delta)}</>;
}

/**
 * The heart and its number on a book page.
 *
 * A freshly listed book has no favourites, and a "0" beside a heart reads as a verdict on the book
 * rather than as a fact about it. The line stays out until somebody has saved the copy, and it
 * appears the moment the reader does, because it counts the same way the number always did: the
 * server's figure plus this reader's own change.
 */
export function FavoriteStat({
  listingId,
  base,
  label,
}: {
  listingId: string;
  base: number;
  /** What the number counts, for a screen reader: the heart says nothing on its own. */
  label: string;
}) {
  const { isFavorite, initialIds, ready } = useFavorites();
  const delta = ready
    ? Number(isFavorite(listingId)) - Number(initialIds.includes(listingId))
    : 0;
  const count = Math.max(0, base + delta);

  if (count === 0) return null;

  return (
    <p className="t-meta mt-1 flex items-center justify-end gap-1.5 text-muted tabular-nums">
      <HeartIcon size={14} />
      {count}
      <span className="sr-only"> {label}</span>
    </p>
  );
}

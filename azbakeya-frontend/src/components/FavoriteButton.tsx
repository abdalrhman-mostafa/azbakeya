"use client";

import { useRef } from "react";
import { useFavorites } from "@/components/favorites-store";
import { HeartIcon } from "@/components/icons";
import { cx } from "@/lib/ui";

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
        {active ? "Saved" : "Add to Favorites"}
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
  const { isFavorite, ready } = useFavorites();
  const initial = useRef<boolean | null>(null);

  if (ready && initial.current === null) initial.current = isFavorite(listingId);

  const now = ready ? isFavorite(listingId) : (initial.current ?? false);
  const delta = initial.current === null ? 0 : Number(now) - Number(initial.current);

  return <>{Math.max(0, base + delta)}</>;
}

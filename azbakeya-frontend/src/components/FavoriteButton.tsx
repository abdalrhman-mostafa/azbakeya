"use client";

import { useState } from "react";
import { useFavorites } from "@/components/favorites-store";
import { HeartIcon } from "@/components/icons";
import { cx } from "@/lib/ui";

/**
 * The heart springs 1 to 1.15 and back over 240ms on a press: transform only, on the spring
 * curve, and nothing at all when the reader has asked for reduced motion.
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
  const [spring, setSpring] = useState(false);

  function press() {
    toggle(listingId);
    setSpring(true);
    window.setTimeout(() => setSpring(false), 260);
  }

  const heart = (
    <HeartIcon
      size={15}
      filled={active}
      className={cx(
        spring && "heart-spring",
        active ? "text-accent" : variant === "pill" ? "text-muted" : "",
      )}
    />
  );

  if (variant === "pill") {
    return (
      <button
        type="button"
        onClick={press}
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
      onClick={press}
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

"use client";

import { useState } from "react";
import type { PlateTone } from "@/data/types";
import { cx } from "@/lib/ui";

/** The plate tone per condition. The tone is a database field, not a guess in the browser. */
export const PLATE_TONE: Record<PlateTone, string> = {
  new: "bg-plate-new",
  "like-new": "bg-plate-like-new",
  good: "bg-plate-good",
  acceptable: "bg-plate-acceptable",
};

/** The inset of a cover on its plate: 24px from the shelf up, tighter on a 96px thumbnail. */
const INSET: Record<"sm" | "md" | "lg", string> = {
  sm: "8px",
  md: "24px",
  lg: "24px",
};

const TITLE = {
  sm: "text-[11px]",
  md: "text-[19px]",
  lg: "text-[26px] sm:text-[30px]",
} as const;

const PAD = {
  sm: "p-2",
  md: "px-4 pt-4",
  lg: "px-6 pt-7",
} as const;

const FRAME = {
  sm: "inset-[4px]",
  md: "inset-[9px_10px_11px_18px]",
  lg: "inset-[14px_16px_16px_26px]",
} as const;

/**
 * The images the card tries, in order: the stored cover, the cover by ISBN, then the cover by title
 * and author for the listings that have no ISBN (or whose ISBN no source knows). The last one is
 * what makes a stall of old Arabic paperbacks show covers instead of plates.
 */
export function coverSources({
  coverUrl,
  isbn,
  title,
  author,
  size = "md",
}: {
  coverUrl?: string | null;
  isbn?: string;
  title?: string;
  author?: string;
  size?: keyof typeof TITLE;
}): string[] {
  const sources: string[] = [];
  if (coverUrl) sources.push(coverUrl);

  // s=L is the 1200px render; s=S is the small one the ruled rows use.
  const scale = size === "sm" ? "S" : "L";

  const clean = isbn?.replace(/[^0-9Xx]/g, "");
  if (clean && (clean.length === 10 || clean.length === 13)) {
    sources.push(`/covers/${clean}?s=${scale}`);
  }

  const named = title?.trim();
  if (named) {
    const query = new URLSearchParams({ title: named, s: scale });
    if (author?.trim()) query.set("author", author.trim());
    sources.push(`/covers/search?${query.toString()}`);
  }

  return sources;
}

/**
 * Every cover is 2:3, the shape of a book, contained with a 24px inset on a warm plate whose
 * tone comes from the copy's condition. No radius, no shadow. A real cover image is drawn whole
 * on the plate (nothing cropped); when there is no image, the plate carries the type itself.
 */
export function BookCover({
  tone,
  title,
  titleAr,
  author,
  authorAr,
  coverUrl,
  isbn,
  size = "md",
  className,
  action,
}: {
  tone: PlateTone;
  title: string;
  titleAr?: string;
  author: string;
  authorAr?: string;
  coverUrl?: string | null;
  isbn?: string;
  size?: keyof typeof TITLE;
  className?: string;
  /** "View listing", shown on hover over the cover instead of always sitting there. */
  action?: boolean;
}) {
  const sources = coverSources({ coverUrl, isbn, title, author, size });
  const [attempt, setAttempt] = useState(0);
  const src = sources[attempt] ?? null;
  const showImage = src !== null;

  return (
    <div className={cx("relative", className)}>
      <div
        className={cx("plate cover-lift", PLATE_TONE[tone])}
        style={{ ["--plate-inset" as string]: INSET[size] }}
      >
        {showImage ? (
          <div className="relative h-full w-full">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={`Cover of ${title}`}
              loading="lazy"
              decoding="async"
              draggable={false}
              onError={() => setAttempt((current) => current + 1)}
              className="absolute inset-0 h-full w-full object-contain"
            />
          </div>
        ) : (
          <div
            className={cx(
              "relative h-full w-full overflow-hidden text-brown",
              PAD[size],
            )}
          >
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 w-[3px] bg-brown/20"
            />
            <span
              aria-hidden="true"
              className={cx("absolute border border-brown/25", FRAME[size])}
            />

            <p
              dir={titleAr ? "rtl" : "ltr"}
              lang={titleAr ? "ar" : undefined}
              className={cx(
                titleAr ? "font-arabic" : "font-display font-semibold",
                "relative mt-1 line-clamp-3 leading-[1.25] tracking-[-0.01em]",
                titleAr ? "text-right" : "text-left",
                TITLE[size],
              )}
            >
              {titleAr ?? title}
            </p>
            {size !== "sm" && (
              <p
                dir="auto"
                className="relative mt-2 truncate text-[9px] tracking-[0.18em] uppercase opacity-70"
              >
                {authorAr ?? author}
              </p>
            )}

            <span aria-hidden="true" className="page-edge absolute inset-x-0 bottom-0 h-[4px]" />
          </div>
        )}

        {action && (
          <span aria-hidden="true" className="cover-action">
            View listing
          </span>
        )}
      </div>

      <span
        aria-hidden="true"
        className={cx(
          "absolute right-[10%] bg-brown-2",
          size === "lg" ? "-bottom-4 h-8 w-4" : "-bottom-1.5 h-3.5 w-2",
        )}
        style={{ clipPath: "polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%)" }}
      />
    </div>
  );
}

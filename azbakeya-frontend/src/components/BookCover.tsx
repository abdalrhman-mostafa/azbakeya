"use client";

import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import type { PlateTone } from "@/data/types";
import { cx } from "@/lib/ui";

/** The three render sizes the cover route serves. Kept local so a client component never imports the route module. */
type SizeKey = "S" | "M" | "L";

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
 * The images the card tries, in order: the seller's stored cover, then the cover for the ISBN.
 *
 * The title search is used only when the listing has no ISBN. It is a guess at the edition, and a
 * guess is only better than the plate when there is nothing exact to ask for: for a listing with an
 * ISBN, falling back to it put a different printing's cover on the same book whenever the ISBN
 * lookup was slow, and on a blank author it could put a different book's cover there. A listing
 * with an ISBN whose cover cannot be fetched now shows the plate, which prints the title the seller
 * gave.
 */
/**
 * The width an uploaded photo is asked for, by size. The listing page draws its cover at most 264
 * CSS px wide, so 400 is already more than a 1.5x screen needs; the API refuses any width that is
 * not one of these three.
 */
const UPLOAD_WIDTH: Record<SizeKey, number> = { S: 160, M: 400, L: 400 };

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

  // S is the 160px row thumbnail, M the 200px card, L the detail page's larger render.
  const scale = size === "sm" ? "S" : size === "lg" ? "L" : "M";

  // A seller's own photograph of their copy is not a cover we fetch from anywhere: it is stored in
  // our bucket and streamed by our own upload route, so its address is drawn exactly as it is. Only
  // an address on someone else's host needs the remote proxy, and only that proxy can fetch it.
  const ownUpload = coverUrl?.startsWith("/") ? coverUrl : null;
  // A card draws 200px of a photo the API keeps at 800: asking for the width it draws is the
  // difference between a 12 KB cover and a 190 KB one. An address with no width still works and
  // still gets the master, which is what every listing saved before this carries.
  if (ownUpload) sources.push(`${ownUpload}${ownUpload.includes("?") ? "&" : "?"}w=${UPLOAD_WIDTH[scale]}`);

  const clean = isbn?.replace(/[^0-9Xx]/g, "");
  const hasIsbn = Boolean(clean && (clean.length === 10 || clean.length === 13));
  if (hasIsbn) {
    // The ISBN route resolves the same cover server-side and caches it. The listing's own stored
    // address is not drawn into the page: a page full of books.google.com images is a page Google
    // rate limits (429), and a crawler that sees those gets no preview.
    sources.push(`/covers/${clean}?s=${scale}`);
  } else if (coverUrl) {
    // No ISBN to resolve by, but we know the address: fetch it once through our own route rather
    // than pointing the browser and every crawler at the image host. The width is the width the
    // card draws, so a 400px card is not sent the 800px original.
    sources.push(`/covers/remote?u=${encodeURIComponent(coverUrl)}&w=${UPLOAD_WIDTH[scale]}`);
  } else {
    const named = title?.trim();
    if (named) {
      const query = new URLSearchParams({ title: named, s: scale });
      if (author?.trim()) query.set("author", author.trim());
      sources.push(`/covers/search?${query.toString()}`);
    }
  }

  return sources;
}

/**
 * The pixels each size is asked for. The browser reserves the 2:3 box from these before the image
 * arrives, and the plate's own aspect-ratio keeps the page from moving if it does not.
 */
const PIXELS: Record<SizeKey, { width: number; height: number }> = {
  S: { width: 160, height: 240 },
  M: { width: 400, height: 600 },
  L: { width: 640, height: 960 },
};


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
  priority = false,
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
  /** The overlay shown on hover over the cover, in the reader's language. */
  action?: boolean;
  /** The first cards on a page: fetched at once instead of waiting for the lazy margin. */
  priority?: boolean;
}) {
  // The overlay is a word, so it comes from the dictionary: it was a hardcoded "View listing" and
  // showed in English on every Arabic page.
  const locale = useLocale();
  const sources = coverSources({ coverUrl, isbn, title, author, size });
  const scaleKey: SizeKey = size === "sm" ? "S" : size === "lg" ? "L" : "M";
  const [attempt, setAttempt] = useState(0);
  const src = sources[attempt] ?? null;
  const showImage = src !== null;
  const imgRef = useRef<HTMLImageElement | null>(null);

  // An image that failed before React attached its handler never fires onError, so a cover the
  // server could not find stayed a broken image with the alt text showing. This asks the element
  // itself once it is mounted and moves on to the next source, or to the plate.
  useEffect(() => {
    const image = imgRef.current;
    if (image && image.complete && image.naturalWidth === 0) {
      setAttempt((current) => current + 1);
    }
  }, [src]);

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
              ref={imgRef}
              src={src}
              alt=""
              width={PIXELS[scaleKey].width}
              height={PIXELS[scaleKey].height}
              loading={priority ? "eager" : "lazy"}
              fetchPriority={priority ? "high" : undefined}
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
              className="absolute inset-y-0 start-0 w-[3px] bg-brown/20"
            />
            <span
              aria-hidden="true"
              className={cx("absolute border border-brown/25", FRAME[size])}
            />

            {/* The direction comes from the title itself, not from whether a separate Arabic
                field was filled in: a seller who types an Arabic title in the one title box is the
                normal case, and forcing ltr on it reordered its digits and any Latin token inside
                it. break-words keeps one long unbreakable token (an ISBN pasted as a title, say)
                inside the plate instead of running past its edge. */}
            <p
              dir="auto"
              lang={titleAr ? "ar" : undefined}
              className={cx(
                titleAr ? "font-arabic" : "font-display font-semibold",
                "relative mt-1 line-clamp-3 leading-[1.25] tracking-[-0.01em] break-words",
                "text-start",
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
            {t(locale, "sell.viewListing")}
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

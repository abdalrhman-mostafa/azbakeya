"use client";

import { useEffect, useRef, useState } from "react";
import { PLATE_TONE } from "@/components/BookCover";
import { ANGLE_LABEL, COVER_ANGLES, CoverView } from "@/components/CoverView";
import type { BookListing } from "@/data/types";
import { cx } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";

/**
 * The gallery.
 *
 * When the seller uploaded photos, those are the listing: the photo they chose first is the large
 * one, and the rest are the numbered plates under it. The plates used to be drawn in CSS and shown
 * whatever the seller had uploaded, which is why a photo could be saved and still never appear here.
 *
 * A listing with no photos keeps the drawn plates, so the page never shows an empty frame.
 */
export function BookGallery({ book }: { book: BookListing }) {
  const [active, setActive] = useState(0);
  const locale = useLocale();
  // A photo row can outlive the object it points at. When the image fails, the page shows the
  // drawn plate instead of a broken frame; the row is not deleted from here.
  const [failed, setFailed] = useState<string[]>([]);
  const mainRef = useRef<HTMLImageElement | null>(null);

  const photos = book.photos ?? [];
  const currentUrl = photos.length > 0 ? photos[Math.min(active, photos.length - 1)].url : null;

  // An image that failed before React attached its handler never fires onError: the browser gave up
  // while the page was still server-rendered. Check the one that is on screen once it mounts.
  useEffect(() => {
    const check = () => {
      const img = mainRef.current;
      if (!img || !img.complete || img.naturalWidth !== 0 || !currentUrl) return;
      // The same string the render compares against: the photo's own URL, not the absolute one the
      // browser resolved it to.
      setFailed((f) => (f.includes(currentUrl) ? f : [...f, currentUrl]));
    };
    // Deferred rather than called inline, because a synchronous setState in an effect is the
    // cascading-render pattern the lint gate refuses. Three ticks: the one just after hydration for
    // an image that already failed, and two later ones for a slow request that fails afterwards.
    const ticks = [setTimeout(check, 0), setTimeout(check, 400), setTimeout(check, 2000)];
    return () => ticks.forEach(clearTimeout);
  }, [active, failed.length, currentUrl]);

  if (photos.length > 0) {
    const current = photos[Math.min(active, photos.length - 1)];
    return (
      <div>
        <div className="flex min-h-[240px] items-center justify-center sm:min-h-[480px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {failed.includes(current.url) ? (
            <div
              className={cx(
                "flex min-h-[240px] w-[180px] items-center justify-center border border-rule-2 p-4 text-center sm:min-h-[480px] sm:w-[280px] sm:p-6",
                PLATE_TONE.good,
              )}
            >
              <span className="t-display-sm text-brown">{book.title}</span>
            </div>
          ) : (
            <img
              ref={mainRef}
              src={current.url}
              alt={book.title}
              onError={() => setFailed((f) => (f.includes(current.url) ? f : [...f, current.url]))}
              className="max-h-[240px] w-auto max-w-full border border-rule-2 object-contain sm:max-h-[480px]"
            />
          )}
        </div>

        {photos.length > 1 && (
          <ul className="mt-6 flex flex-wrap gap-4" aria-label={t(locale, "gallery.photos")}>
            {photos.map((photo, index) => (
              <li key={photo.id}>
                <button
                  type="button"
                  onClick={() => setActive(index)}
                  aria-label={t(locale, "gallery.caption").replace("{n}", String(index + 1)).replace("{m}", String(photos.length))}
                  aria-pressed={index === active}
                  className="group block text-left"
                >
                  <span
                    className={cx(
                      "relative block h-[60px] w-10 overflow-hidden transition-colors duration-[140ms]",
                      index === active ? "border border-brown" : "border border-rule-2 opacity-70 group-hover:opacity-100",
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.url} alt="" className="h-full w-full object-cover" />
                  </span>
                  <span className="plate-caption mt-1.5 block whitespace-nowrap">
                    {t(locale, "gallery.caption").replace("{n}", String(index + 1)).replace("{m}", String(photos.length))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const total = COVER_ANGLES.length;

  return (
    <div>
      <div className="flex min-h-[240px] items-center justify-center sm:min-h-[480px]">
        <CoverView book={book} angle={COVER_ANGLES[active]} />
      </div>

      <ul className="mt-6 flex flex-wrap gap-4" aria-label="Plates">
        {COVER_ANGLES.map((angle, index) => (
          <li key={angle}>
            <button
              type="button"
              onClick={() => setActive(index)}
              aria-label={ANGLE_LABEL[angle]}
              aria-pressed={index === active}
              className="group block text-left"
            >
              <span
                className={cx(
                  "relative block h-[60px] w-10 overflow-hidden transition-colors duration-[140ms]",
                  PLATE_TONE[book.plateTone],
                  index === active
                    ? "border border-brown"
                    : "border border-rule-2 opacity-70 group-hover:opacity-100",
                )}
              >
                <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-brown/20" />
                <span aria-hidden="true" className="absolute inset-[4px_4px_6px_7px] border border-brown/25" />
                <span aria-hidden="true" className="page-edge absolute inset-x-0 bottom-0 h-[3px]" />
              </span>
              <span className="plate-caption mt-1.5 block whitespace-nowrap">
                Plate {index + 1} of {total}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

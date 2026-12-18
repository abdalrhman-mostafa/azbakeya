"use client";

import { useState } from "react";
import { PLATE_TONE } from "@/components/BookCover";
import { ANGLE_LABEL, COVER_ANGLES, CoverView } from "@/components/CoverView";
import type { BookListing } from "@/data/types";
import { cx } from "@/lib/ui";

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

  const photos = book.photos ?? [];
  if (photos.length > 0) {
    const current = photos[Math.min(active, photos.length - 1)];
    return (
      <div>
        <div className="flex min-h-[420px] items-center justify-center sm:min-h-[480px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={current.url}
            alt={`${book.title}, photo ${Math.min(active, photos.length - 1) + 1} of ${photos.length}`}
            className="max-h-[480px] w-auto max-w-full border border-rule-2 object-contain"
          />
        </div>

        {photos.length > 1 && (
          <ul className="mt-6 flex flex-wrap gap-4" aria-label="Photos">
            {photos.map((photo, index) => (
              <li key={photo.id}>
                <button
                  type="button"
                  onClick={() => setActive(index)}
                  aria-label={`Photo ${index + 1} of ${photos.length}`}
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
                    Photo {index + 1} of {photos.length}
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
      <div className="flex min-h-[420px] items-center justify-center sm:min-h-[480px]">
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

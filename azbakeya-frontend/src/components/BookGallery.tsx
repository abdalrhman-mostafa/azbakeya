"use client";

import { useState } from "react";
import { PLATE_TONE } from "@/components/BookCover";
import { ANGLE_LABEL, COVER_ANGLES, CoverView } from "@/components/CoverView";
import type { BookListing } from "@/data/types";
import { cx } from "@/lib/ui";

/**
 * The cover plate and its numbered plates. Each thumbnail is a plate with a caption, the way a
 * catalogue prints them: "Plate 2 of 4". No frame around the plate itself, no shadow.
 */
export function BookGallery({ book }: { book: BookListing }) {
  const [active, setActive] = useState(0);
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

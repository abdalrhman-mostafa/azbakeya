import { BookCover } from "@/components/BookCover";
import type { BookListing, PlateTone } from "@/data/types";
import { cx } from "@/lib/ui";
import { listingTitle } from "@/lib/listing-title";
import type { Locale } from "@/lib/i18n/locales";

const TONE: Record<PlateTone, string> = {
  new: "bg-plate-new",
  "like-new": "bg-plate-like-new",
  good: "bg-plate-good",
  acceptable: "bg-plate-acceptable",
};

export type CoverAngle = "front" | "spine" | "pages" | "back";

export const COVER_ANGLES: CoverAngle[] = ["front", "spine", "pages", "back"];

export const ANGLE_LABEL: Record<CoverAngle, string> = {
  front: "Front cover",
  spine: "Spine",
  pages: "Page edge and bookmark",
  back: "Back cover",
};

/** The listing photos, drawn in CSS: no external image can break. */
export function CoverView({
  book,
  angle,
  locale = "en",
}: {
  book: BookListing;
  angle: CoverAngle;
  locale?: Locale;
}) {
  const tone = TONE[book.plateTone];

  if (angle === "front") {
    return (
      <BookCover
        tone={book.plateTone}
        title={listingTitle(book.title, locale)}
        titleAr={book.titleAr}
        author={book.author}
        authorAr={book.authorAr}
        coverUrl={book.coverUrl}
        isbn={book.isbn}
        size="lg"
        className="w-full max-w-[264px]"
      />
    );
  }

  if (angle === "spine") {
    return (
      <div className="relative flex h-[300px] items-center justify-center">
        <div
          className={cx(
            "relative flex h-full w-16 items-center justify-center overflow-hidden border border-rule-2",
            tone,
          )}
        >
          <span
            aria-hidden="true"
            className="absolute inset-y-0 right-0 w-[6px] bg-[rgba(61,54,53,0.16)]"
          />
          <p
            dir="auto"
            className="rotate-180 text-[12px] font-semibold tracking-wide text-brown [writing-mode:vertical-rl]"
          >
            {listingTitle(book.titleAr ?? book.title, locale)}
          </p>
        </div>
        <span
          aria-hidden="true"
          className="absolute right-[18%] bottom-0 h-5 w-2.5 bg-accent [clip-path:polygon(0_0,100%_0,100%_100%,50%_66%,0_100%)]"
        />
      </div>
    );
  }

  if (angle === "pages") {
    return (
      <div className="flex h-[300px] w-[200px] flex-col overflow-hidden rounded-none">
        <div className={cx("flex-1", tone)}>
          <div className="flex h-full flex-col justify-end p-5">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-brown/60 uppercase">
              {book.genre}
            </p>
            <p className="mt-1 text-[13px] text-brown/85">
              {book.condition} · {book.language}
            </p>
          </div>
        </div>
        <div className="page-edge h-16 w-full" />
        <div className="relative h-6 w-full bg-ivory">
          <span
            aria-hidden="true"
            className="absolute -top-1 right-8 h-10 w-3 bg-accent [clip-path:polygon(0_0,100%_0,100%_100%,50%_66%,0_100%)]"
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className={cx(
        "flex h-[300px] w-[200px] flex-col justify-between rounded-none p-5",
        tone,
      )}
    >
      <p className="text-[11px] leading-relaxed text-brown/80">
        {book.description}
      </p>
      <div className="flex items-end justify-between">
        <span className="text-[9px] font-semibold tracking-[0.14em] text-brown/60 uppercase">
          Azbakeya
        </span>
        <span aria-hidden="true" className="flex items-end gap-[2px]">
          {[3, 6, 2, 5, 3, 6, 4, 2, 5].map((height, index) => (
            <span
              key={index}
              style={{ height: `${height * 2.2}px` }}
              className="w-[2px] bg-cream-2"
            />
          ))}
        </span>
      </div>
    </div>
  );
}

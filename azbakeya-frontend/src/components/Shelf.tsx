"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BookCover } from "@/components/BookCover";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { SwapText } from "@/components/SwapText";
import type { BookListing } from "@/data/types";
import { t } from "@/lib/i18n/dictionary";
import { CONDITION_WORD } from "@/lib/i18n/words";
import { useLocale } from "@/lib/i18n/use-locale";
import { joinPath, localePrefix } from "@/lib/paths";
import { dragDelta, measureScrollSign, stepDelta, type ScrollSign } from "@/lib/shelf-scroll";
import { listingTitle } from "@/lib/listing-title";

/**
 * The shelf: covers standing on one hairline rule, a spine set vertically between every third
 * one, and small-caps captions under the rule. The strip drags with momentum and settles on the
 * nearest cover; when it settles, the caption under the shelf swaps to the book you landed on.
 *
 * Smooothy drives the motion. The track is a plain horizontal scroller underneath, so a phone with
 * reduced motion turned on, or a browser without the engine, still gets a working snapping shelf,
 * and the caption follows the scroll position instead.
 *
 * Keyboard: the track is focusable. Left and Right move one cover, Home and End jump to either
 * end, and the two buttons do the same for anyone using a pointer.
 */
export function Shelf({
  books,
  label,
  note,
  captionOf = "of",
  captionSwap = "swap",
  captionCurrency = "EGP",
  arrowPrev = "Previous books",
  arrowNext = "More books",
  swapWord = "Swap",
  currency = "EGP",
  rtl = false,
  placeNames,
}: {
  books: BookListing[];
  label: string;
  note?: string;
  /** The words the caption under the rule is built from, in the reader's language. */
  captionOf?: string;
  captionSwap?: string;
  captionCurrency?: string;
  arrowPrev?: string;
  arrowNext?: string;
  swapWord?: string;
  currency?: string;
  /** In a right-to-left interface the arrow that advances points left, not right. */
  rtl?: boolean;
  /** District names in the reader's language, when the page knows them. */
  placeNames?: Map<string, string>;
}) {
  const locale = useLocale();
  // The prefix comes from the language, never from a caller: a base passed in wrongly is what made
  // every book on the Arabic homepage point at a host called "books".
  const prefix = localePrefix(locale);
  const trackRef = useRef<HTMLDivElement | null>(null);
  // a drag must not turn into a tap on the cover it started on
  const dragStartX = useRef(0);
  const dragged = useRef(false);
  // Which way this browser counts scrollLeft in a right-to-left rail: measured on the element, never
  // assumed. The two conventions disagree, and assuming one is what moves the rail the wrong way on
  // the browsers that use the other.
  const sign = useRef<ScrollSign>(1);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  const [settled, setSettled] = useState(0);

  // There is one drag path, for both languages: the native scroller, driven by the pointer handler
  // below and snapped by CSS. It used to be two - a drag engine for English and the native scroller
  // for Arabic - and the engine one was inert on the live site: the rail did not move on a drag, and
  // on a desktop the drag landed as a tap on the cover it started on and opened the book. The
  // Arabic path was the one measured working at both widths, so it is the one that stayed.

  // The drag, attached to the element itself.
  //
  // Measured on the live page before writing this: the track is dir=rtl with overflow-x auto, its
  // scrollLeft runs from 0 at the right edge to -1898 at the left, and setting it by hand works
  // (scrollLeft = -200 lands on -188). What did not work was doing it from the React pointer props:
  // the events fire, and the value written during the drag does not stick. Native listeners on the
  // element do, which is also how the arrows already move the rail.
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    // Measure once, before the first drag can use it. The snap is turned off for the one-pixel probe
    // so it cannot pull the rail back before the reading is taken.
    const snap = track.style.scrollSnapType;
    track.style.scrollSnapType = "none";
    sign.current = measureScrollSign(track);
    track.style.scrollSnapType = snap;

    let down = false;
    let lastX = 0;

    let captured = false;

    const onDown = (event: PointerEvent) => {
      down = true;
      captured = false;
      lastX = event.clientX;
      dragStartX.current = event.clientX;
      dragged.current = false;
      // No capture on pointerdown. Capturing retargets the click to the track, so a plain tap on a
      // card never reached the card's own link and the book would not open in Arabic. The pointer is
      // captured only once it has actually moved, which is when a drag has begun and a click no
      // longer matters.
      // The track snaps to a slide, and a mandatory snap point beats every scrollLeft written while
      // it is on: the rail moved a pixel and snapped straight back, which is why the drag looked
      // dead in Arabic even though the pointer events were arriving. The snap is turned off for the
      // length of the drag and put back on release, where it lands the rail on a slide.
      track.style.scrollSnapType = "none";
    };
    const onMove = (event: PointerEvent) => {
      if (Math.abs(event.clientX - dragStartX.current) > 6) dragged.current = true;
      if (!down) return;
      if (!captured && dragged.current) {
        captured = true;
        track.setPointerCapture(event.pointerId);
      }
      const dx = event.clientX - lastX;
      lastX = event.clientX;
      // Arabic is flipped, by his instruction, twice, after trying it on his own phone: there a
      // swipe towards the next book moves forward. The buttons and the arrow keys already did, and
      // they are untouched. The measured convention stays underneath, so the flip is one direction
      // for every browser rather than one per browser.
      track.scrollLeft += (rtl ? -1 : 1) * dragDelta(dx, sign.current);
    };
    const onUp = (event: PointerEvent) => {
      down = false;
      captured = false;
      if (track.hasPointerCapture(event.pointerId)) track.releasePointerCapture(event.pointerId);
      track.style.scrollSnapType = "";
    };
    const onCancel = () => {
      down = false;
      captured = false;
      track.style.scrollSnapType = "";
    };

    track.addEventListener("pointerdown", onDown);
    track.addEventListener("pointermove", onMove);
    track.addEventListener("pointerup", onUp);
    track.addEventListener("pointercancel", onCancel);
    return () => {
      track.removeEventListener("pointerdown", onDown);
      track.removeEventListener("pointermove", onMove);
      track.removeEventListener("pointerup", onUp);
      track.removeEventListener("pointercancel", onCancel);
    };
  }, [rtl]);

  // The track is a native scroller: the caption and the arrows follow scrollLeft.
  const onScroll = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const slide = track.firstElementChild as HTMLElement | null;
    if (!slide) return;
    // Distance from the start of the rail, whichever way this browser counts it.
    const travelled = Math.abs(track.scrollLeft);
    const index = Math.round(travelled / Math.max(slide.offsetWidth, 1));
    setSettled(Math.max(0, Math.min(index, books.length - 1)));
    // The two arrows are told where the rail is here as well as in the drag engine's loop: without
    // this, the native path left Previous disabled for good and More enabled at the end.
    const max = track.scrollWidth - track.clientWidth;
    setAtStart(travelled <= 1);
    setAtEnd(travelled >= max - 1);
  }, [books.length, rtl]);

  // There is no engine loop to tell the arrows where they are, so the position is read
  // once on mount as well as on every scroll.
  useEffect(() => {
    if (books.length < 2) return;
    const track = trackRef.current;
    if (!track) return;
    const travelled = Math.abs(track.scrollLeft);
    const max = track.scrollWidth - track.clientWidth;
    setAtStart(travelled <= 1);
    setAtEnd(travelled >= max - 1);
  }, [books.length, rtl]);

  const step = useCallback((direction: -1 | 1) => {
    const track = trackRef.current;
    const slide = track?.firstElementChild as HTMLElement | null;
    if (!track || !slide) return;
    // "Next" is towards the next book, and in Arabic the next book is to the left. Which sign of
    // scrollLeft that is depends on the browser, so it comes from the measured convention.
    const distance = slide.offsetWidth + 20;
    track.scrollBy({ left: stepDelta(direction, distance, sign.current), behavior: "smooth" });
  }, [rtl]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // Right and Left are the arrows the reader sees, not the letters on the keyboard: in Arabic
    // the arrow that advances points left, so Left is what moves the shelf forward.
    const forward = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    if (event.key === forward) {
      event.preventDefault();
      step(1);
    } else if (event.key === back) {
      event.preventDefault();
      step(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      // Home is the first book: the right edge in Arabic, which is scrollLeft 0 there too.
      trackRef.current?.scrollTo({ left: 0, behavior: "smooth" });
    } else if (event.key === "End") {
      event.preventDefault();
      const track = trackRef.current;
      if (track) track.scrollTo({ left: sign.current * track.scrollWidth, behavior: "smooth" });
    }
  };

  const current = books[settled] ?? books[0];
  // Plain numbers, not folios. The caption used to zero-pad both to three digits, so the first
  // book of twelve read "001 من 012": three digits in a row next to each other with nothing to say
  // which was the position and which the count, and in Arabic it read as one run of zeros. A reader
  // says the first of twelve, and the interface counts in Latin digits in both languages.
  const position = String(settled + 1);
  const total = String(books.length);
  // the caption under the rule: the folio, the book, the price or the swap
  const title = current?.title ?? "";

  // One card, drawn twice: in the rail on a desk, in the two-column grid on a phone.
  const card = (book: BookListing, priority = false) => {
    // The same two facts the catalogue rows carry, in the same order and the same words: a reader
    // deciding from the shelf needs to know where the copy is and what shape it is in.
    const condition = t(locale, CONDITION_WORD[book.condition]);
    const district = book.district ? (placeNames?.get(book.district) ?? book.district) : "";
    return (
      <Link
        href={joinPath(prefix, `/books/${book.id}`)}
        draggable={false}
        onDragStart={(event) => event.preventDefault()}
        className="group min-w-0 flex-1"
      >
        <div className="shelf-stand">
          <BookCover
            tone={book.plateTone}
            title={listingTitle(book.title, locale)}
            titleAr={book.titleAr}
            author={book.author}
            authorAr={book.authorAr}
            coverUrl={book.coverUrl}
            isbn={book.isbn}
            size="md"
            action
            priority={priority}
          />
        </div>
        <p className="shelf-caption mt-2.5 line-clamp-2 min-h-[2.6em]">{listingTitle(book.title, locale)}</p>
        <p className="t-meta mt-0.5 truncate text-muted">{book.author}</p>
        {/* One quiet line, the same one the browse rows print: condition, then place. */}
        <p className="t-meta mt-0.5 truncate text-muted">
          {[condition, district].filter(Boolean).join(" \u00b7 ")}
        </p>
        {/* the phone: the price under the caption, so the first books carry one */}
        <p className="mt-1 font-display text-[15px] font-semibold leading-none text-brown tabular-nums sm:hidden">
          {book.priceEgp === null ? (
            swapWord
          ) : (
            <>
              {book.priceAsEntered}
              <span className="ms-1 align-baseline text-[9px] font-normal tracking-[0.14em] uppercase text-muted">
                {currency}
              </span>
            </>
          )}
        </p>
      </Link>
    );
  };

  return (
    <div>
      {/* the rail, at every width: the drag, the caption row and the arrows come with it */}
      <div>
        <div
          ref={trackRef}
          className="shelf-track"
          tabIndex={0}
          role="group"
          aria-label={t(locale, "aria.shelfHint").replace("{label}", label)}
          onKeyDown={onKeyDown}
          onScroll={onScroll}
          onClickCapture={(event) => {
            if (!dragged.current) return;
            event.preventDefault();
            event.stopPropagation();
            dragged.current = false;
          }}
        >
          {books.map((book, index) => (
            <div key={book.id} className="shelf-slide">
              {/* The first three are what a reader sees without scrolling, so they are fetched
                  at once; the rest wait for the lazy margin like every other cover. */}
              <div className="flex w-full items-end">{card(book, index < 3)}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 flex flex-nowrap items-baseline justify-between gap-3 border-t border-rule-2 pt-3">
        <p className="shelf-caption min-w-0" data-shelf-caption aria-live="polite">
          <SwapText
            text={`${position} ${captionOf} ${total} · ${title}${
              current?.priceEgp === null
                ? ` · ${captionSwap}`
                : current
                  ? ` · ${current.priceAsEntered} ${captionCurrency}`
                  : ""
            }`}
          />
        </p>
        <div className="flex shrink-0 items-center gap-4">
          <p className="shelf-caption hidden sm:block">{note ?? `${books.length} on the shelf`}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => step(-1)}
              disabled={atStart}
              aria-label={arrowPrev}
              className="inline-flex h-9 w-9 items-center justify-center border border-rule-2 text-brown-2 transition-colors duration-[140ms] hover:border-brown hover:text-brown disabled:opacity-30 disabled:hover:border-rule-2"
            >
              {rtl ? <ChevronRightIcon size={15} /> : <ChevronLeftIcon size={15} />}
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              disabled={atEnd}
              aria-label={arrowNext}
              className="inline-flex h-9 w-9 items-center justify-center border border-rule-2 text-brown-2 transition-colors duration-[140ms] hover:border-brown hover:text-brown disabled:opacity-30 disabled:hover:border-rule-2"
            >
              {rtl ? <ChevronLeftIcon size={15} /> : <ChevronRightIcon size={15} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

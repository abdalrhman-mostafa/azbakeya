"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Core from "smooothy";
import { BookCover } from "@/components/BookCover";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { SwapText } from "@/components/SwapText";
import type { BookListing } from "@/data/types";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { joinPath, localePrefix } from "@/lib/paths";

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
}) {
  const locale = useLocale();
  // The prefix comes from the language, never from a caller: a base passed in wrongly is what made
  // every book on the Arabic homepage point at a host called "books".
  const prefix = localePrefix(locale);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const sliderRef = useRef<Core | null>(null);
  // a drag must not turn into a tap on the cover it started on
  const dragStartX = useRef(0);
  const dragged = useRef(false);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  const [settled, setSettled] = useState(0);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || books.length < 2) return;
    // The drag engine is written for a left-to-right track: it scrolls the element and translates
    // every slide by the same amount, and in a right-to-left track those two cancel out - the
    // caption advanced while the shelf stood still. In Arabic the native scroller already speaks
    // RTL: it starts at the right edge, a leftward swipe moves toward the next book, and the arrows
    // below are mirrored to match. So the engine stays for English only.
    if (rtl) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // The engine counts in slides, not pixels, so one pixel of drag has to equal one slide width.
    const first = track.firstElementChild as HTMLElement | null;
    const slideWidth = first ? first.getBoundingClientRect().width : 200;

    let slider: Core;
    try {
      slider = new Core(track, {
        infinite: false,
        snap: true,
        // damped: a fraction of the remaining distance per frame is what makes the drag feel heavy
        lerpFactor: 0.12,
        dragSensitivity: 1 / slideWidth,
        snapStrength: 0.14,
        speedDecay: 0.88,
        // The page keeps its own vertical scroll. A horizontal trackpad gesture is handled below,
        // by us: the engine's own wheel mode swallowed vertical scrolling over a shelf.
        scrollInput: false,
        // the slide settled: swap the caption under the rule
        onSlideChange: (current) => setSettled(Math.max(0, Math.min(current, books.length - 1))),
      });
    } catch {
      return; // the native scroller stays in charge
    }

    sliderRef.current = slider;
    track.dataset.drag = "on";

    // A trackpad's horizontal gesture over a shelf belongs to the shelf; a vertical one belongs to
    // the page. Smooothy's own scrollInput mode took both, which trapped the page, so the shelf only
    // claims the clearly horizontal gesture and steps one slide per gesture.
    let wheelAt = 0;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      event.preventDefault();
      const now = performance.now();
      if (now - wheelAt < 320) return;
      wheelAt = now;
      if (event.deltaX > 0) slider.goToNext();
      else slider.goToPrev();
    };
    track.addEventListener("wheel", onWheel, { passive: false });

    let frame = 0;
    let visible = true;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !frame) frame = requestAnimationFrame(loop);
    });
    observer.observe(track);

    const edges = () => {
      // maxScroll counts backwards from zero, in slides
      setAtStart(slider.current >= -0.5);
      setAtEnd(slider.current <= slider.maxScroll + 0.5);
    };

    let last = -1;
    const loop = () => {
      if (!visible) {
        frame = 0;
        return;
      }
      slider.update();
      if (Math.abs(slider.current - last) > 0.5) {
        last = slider.current;
        edges();
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    edges();

    return () => {
      track.removeEventListener("wheel", onWheel);
      observer.disconnect();
      cancelAnimationFrame(frame);
      slider.destroy();
      sliderRef.current = null;
      delete track.dataset.drag;
    };
  }, [books.length, rtl]);

  // The right-to-left drag, attached to the element itself.
  //
  // Measured on the live page before writing this: the track is dir=rtl with overflow-x auto, its
  // scrollLeft runs from 0 at the right edge to -1898 at the left, and setting it by hand works
  // (scrollLeft = -200 lands on -188). What did not work was doing it from the React pointer props:
  // the events fire, and the value written during the drag does not stick. Native listeners on the
  // element do, which is also how the arrows already move the rail.
  useEffect(() => {
    const track = trackRef.current;
    if (!track || !rtl) return;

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
      // In a right-to-left track the rail starts at 0 on the right and counts backwards, so the
      // movement is added rather than subtracted: dragging right goes back toward the start.
      track.scrollLeft += dx;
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

  // Without the drag engine the track is a native scroller: the caption follows scrollLeft.
  const onScroll = useCallback(() => {
    const track = trackRef.current;
    if (!track || sliderRef.current) return;
    const slide = track.firstElementChild as HTMLElement | null;
    if (!slide) return;
    // A right-to-left scroller starts at 0 on the right edge and counts backwards, so the distance
    // travelled is the absolute value either way.
    const travelled = rtl ? Math.abs(track.scrollLeft) : track.scrollLeft;
    const index = Math.round(travelled / Math.max(slide.offsetWidth, 1));
    setSettled(Math.max(0, Math.min(index, books.length - 1)));
    // The two arrows are told where the rail is here as well as in the drag engine's loop: without
    // this, the native path left Previous disabled for good and More enabled at the end.
    const max = track.scrollWidth - track.clientWidth;
    setAtStart(travelled <= 1);
    setAtEnd(travelled >= max - 1);
  }, [books.length, rtl]);

  // The native path has no engine loop to tell the arrows where they are, so the position is read
  // once on mount as well as on every scroll.
  useEffect(() => {
    if (books.length < 2) return;
    const track = trackRef.current;
    if (!track) return;
    const travelled = rtl ? Math.abs(track.scrollLeft) : track.scrollLeft;
    const max = track.scrollWidth - track.clientWidth;
    setAtStart(travelled <= 1);
    setAtEnd(travelled >= max - 1);
  }, [books.length, rtl]);

  const step = useCallback((direction: -1 | 1) => {
    const slider = sliderRef.current;
    if (slider) {
      if (direction === 1) slider.goToNext();
      else slider.goToPrev();
      return;
    }
    const track = trackRef.current;
    const slide = track?.firstElementChild as HTMLElement | null;
    if (!track || !slide) return;
    // "Next" is towards the next book, and in Arabic the next book is to the left, which in an RTL
    // scroller means a negative offset rather than a positive one.
    const distance = slide.offsetWidth + 20;
    track.scrollBy({ left: rtl ? -direction * distance : direction * distance, behavior: "smooth" });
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
      sliderRef.current?.goToIndex(0);
      // Home is the first book: the right edge in Arabic, which is scrollLeft 0 there too.
      trackRef.current?.scrollTo({ left: 0, behavior: "smooth" });
    } else if (event.key === "End") {
      event.preventDefault();
      sliderRef.current?.goToIndex(books.length - 1);
      const track = trackRef.current;
      if (track) track.scrollTo({ left: rtl ? -track.scrollWidth : track.scrollWidth, behavior: "smooth" });
    }
  };

  const current = books[settled] ?? books[0];
  const position = String(settled + 1).padStart(3, "0");
  const total = String(books.length).padStart(3, "0");
  // the caption under the rule: the folio, the book, the price or the swap
  const title = current?.title ?? "";

  return (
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
        {books.map((book, index) => {
          const withSpine = index % 3 === 2 && index < books.length - 1;
          return (
            <Fragment key={book.id}>
              <div className="shelf-slide" data-spine={withSpine ? "true" : undefined}>
                <div className="flex w-full items-end">
                  <Link
                    href={joinPath(prefix, `/books/${book.id}`)}
                    draggable={false}
                    onDragStart={(event) => event.preventDefault()}
                    className="group min-w-0 flex-1"
                  >
                    <div className="shelf-stand">
                      <BookCover
                        tone={book.plateTone}
                        title={book.title}
                        titleAr={book.titleAr}
                        author={book.author}
                        authorAr={book.authorAr}
                        coverUrl={book.coverUrl}
                        isbn={book.isbn}
                        size="md"
                        action
                      />
                      {withSpine && (
                        <>
                          <div className="shelf-spine" aria-hidden="true">
                            <span>{book.title}</span>
                          </div>
                          <div className="shelf-spine" aria-hidden="true">
                            <span>{books[index + 1]?.title}</span>
                          </div>
                        </>
                      )}
                    </div>
                    <p className="shelf-caption mt-2.5 line-clamp-2 min-h-[2.6em]">
                      {book.title}
                    </p>
                    <p className="t-meta mt-0.5 truncate text-muted">{book.author}</p>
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
                </div>
              </div>
            </Fragment>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-3 border-t border-rule-2 pt-3">
        <p className="shelf-caption" data-shelf-caption aria-live="polite">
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
        <div className="flex items-center gap-4">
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

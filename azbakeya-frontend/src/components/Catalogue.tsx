"use client";

import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { BookCover } from "@/components/BookCover";
import { BookRow } from "@/components/BookRow";
import type { BookListing } from "@/data/types";
import { cx } from "@/lib/ui";

/**
 * The catalogue, two ways. One control flips the same listings between the ruled rows and a cover
 * grid; the covers keep their view-transition names, so they travel between the two positions
 * instead of cutting. The choice is stored per visitor, in this browser only.
 */

type View = "list" | "grid";

const STORE_KEY = "azbakeya:catalogue-view";
const STORE_EVENT = "azbakeya:catalogue-view-changed";

function subscribe(onChange: () => void) {
  window.addEventListener(STORE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(STORE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function getSnapshot(): View {
  try {
    return window.localStorage.getItem(STORE_KEY) === "grid" ? "grid" : "list";
  } catch {
    return "list";
  }
}

/** The server, and the first client render, always start on the list. */
function getServerSnapshot(): View {
  return "list";
}

export function Catalogue({ books, startIndex }: { books: BookListing[]; startIndex: number }) {
  const view = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  function choose(next: View) {
    if (next === view) return;
    const apply = () => {
      try {
        window.localStorage.setItem(STORE_KEY, next);
      } catch {
        // a browser with storage turned off still gets the toggle for this page
      }
      window.dispatchEvent(new Event(STORE_EVENT));
    };

    const doc = document as Document & { startViewTransition?: (callback: () => void) => void };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof doc.startViewTransition === "function" && !reduced) {
      doc.startViewTransition(() => flushSync(apply));
    } else {
      apply();
    }
  }

  return (
    <div>
      <div className="flex items-baseline justify-end gap-1 pt-2 pb-4">
        {(
          [
            ["list", "List"],
            ["grid", "Grid"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => choose(value)}
            aria-pressed={view === value}
            className={cx(
              "inline-flex h-8 items-center border px-3 text-[0.8125rem] tracking-[0.14em] uppercase transition-colors duration-[140ms]",
              view === value
                ? "border-brown text-brown"
                : "border-transparent text-muted hover:text-brown-2",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {view === "list" ? (
        <>
          <div className="row-head t-label text-muted">
            <span>№</span>
            <span aria-hidden="true" />
            <span>Title</span>
            <span className="hidden md:block">Condition</span>
            <span className="hidden text-right md:block">Price</span>
          </div>
          {books.map((book, index) => (
            <BookRow
              key={book.id}
              book={book}
              index={startIndex + index}
              viewId={`cover-${book.id}`}
            />
          ))}
        </>
      ) : (
        <ul className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 lg:grid-cols-4">
          {books.map((book, index) => (
            <li key={book.id} className="flex">
              <Link href={`/books/${book.id}`} className="group flex w-full flex-col">
                <div style={{ viewTransitionName: `cover-${book.id}` }}>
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
                </div>
                <p className="t-index mt-3 block">
                  {String(startIndex + index + 1).padStart(3, "0")}
                </p>
                <p className="t-h3 mt-1 text-brown">
                  <span className="link-draw">{book.title}</span>
                </p>
                <p className="t-meta mt-1 truncate text-muted">{book.author}</p>
                <div className="mt-auto flex items-baseline justify-between gap-2 border-t border-rule pt-2">
                  {book.priceEgp === null ? (
                    <p className="t-label text-brown-2">Swap</p>
                  ) : (
                    <p className="t-price text-brown">
                      {book.priceAsEntered}
                      <span className="t-label ml-1 align-baseline text-muted">EGP</span>
                    </p>
                  )}
                  <p className="t-label text-muted">{book.condition}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

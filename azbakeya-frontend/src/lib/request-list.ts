"use client";

/**
 * The books a reader has gathered for one request, kept in the browser.
 *
 * No account is needed to collect: a visitor can walk the site adding books, and the list is still
 * there when they come back. That is the whole point of keeping it here rather than on the server -
 * the request only becomes a message when they decide to send it, and until then nobody has to be
 * signed in for a pile of books to exist.
 *
 * Only what a request page needs is stored: the book, its price as the seller typed it, and which
 * shop it came from. The shelf itself is asked for again when the page opens, because a book that
 * was taken since is exactly what this page has to show.
 */
export interface RequestedBook {
  id: string;
  title: string;
  priceAsEntered: string;
  sellerId: string;
  sellerName: string;
  addedAt: string;
}

const KEY = "azbakeya.request.v1";
const EVENT = "azbakeya-request-changed";

function parse(raw: string | null): RequestedBook[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter(
      (item): item is RequestedBook =>
        typeof item?.id === "string" && typeof item?.sellerId === "string" && typeof item?.title === "string",
    );
  } catch {
    return [];
  }
}

export function readRequest(): RequestedBook[] {
  if (typeof window === "undefined") return [];
  return parse(window.localStorage.getItem(KEY));
}

function write(books: RequestedBook[]): void {
  window.localStorage.setItem(KEY, JSON.stringify(books));
  window.dispatchEvent(new Event(EVENT));
}

/** True when the book is already in the list; adding twice is not an error, it is a no-op. */
export function inRequest(id: string): boolean {
  return readRequest().some((book) => book.id === id);
}

export function addToRequest(book: Omit<RequestedBook, "addedAt">): RequestedBook[] {
  const books = readRequest();
  if (books.some((item) => item.id === book.id)) return books;
  const next = [...books, { ...book, addedAt: new Date().toISOString() }];
  write(next);
  return next;
}

export function removeFromRequest(id: string): RequestedBook[] {
  const next = readRequest().filter((book) => book.id !== id);
  write(next);
  return next;
}

export function clearRequest(): void {
  write([]);
}

export function subscribeToRequest(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

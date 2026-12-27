"use client";

/**
 * The books a seller adds in one sitting.
 *
 * A book in this list is a real draft on the server: it is created the moment it is added, through
 * the same POST the form already sends. This list is only the sitting - which drafts belong
 * together, in what order they were added, and what each row is showing while the seller works
 * through them. If the list is lost, the drafts are not: they are in the seller's own listings,
 * as drafts, where a draft belongs.
 *
 * Publishing walks the drafts in the order they were added and stops at the first refusal. The
 * books after it stay drafts - a queue that published six of ten and then quietly marked the rest
 * published would be worse than one that stopped and said where.
 */

export type QueueStatus = "draft" | "published" | "refused";

export type QueueBook = {
  /** The draft listing's id. The row is the listing, so this is what every action addresses. */
  id: string;
  title: string;
  coverUrl: string | null;
  priceEgp: number | null;
  condition: string;
  status: QueueStatus;
  /** Why this one was refused, when it was: the API's own code, so the sentence is chosen here. */
  refusal?: "cap" | "listing";
};

export const QUEUE_KEY = "azbakeya.sell.queue";

/** What the browser hands back, or a fresh list. Anything unreadable is an empty sitting, not a crash. */
export function readQueue(raw: string | null): QueueBook[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is QueueBook =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as QueueBook).id === "string" &&
        typeof (item as QueueBook).title === "string",
    );
  } catch {
    return [];
  }
}

export function writeQueue(items: QueueBook[]): string {
  return JSON.stringify(items);
}

/** A book just added goes to the end: the queue is published in the order it was built. */
export function addBook(items: QueueBook[], book: QueueBook): QueueBook[] {
  const rest = items.filter((item) => item.id !== book.id);
  return [...rest, book];
}

export function patchBook(items: QueueBook[], id: string, patch: Partial<QueueBook>): QueueBook[] {
  return items.map((item) => (item.id === id ? { ...item, ...patch } : item));
}

export function removeBook(items: QueueBook[], id: string): QueueBook[] {
  return items.filter((item) => item.id !== id);
}

/** What "publish them all" walks: the drafts, in the order they were added. */
export function draftsInOrder(items: QueueBook[]): QueueBook[] {
  return items.filter((item) => item.status === "draft");
}

export type PublishAnswer =
  | { id: string; ok: true }
  | { id: string; ok: false; refusal: "cap" | "listing" };

export type PublishRun = {
  items: QueueBook[];
  /** The ids that went live in this run, in the order they went. */
  published: string[];
  /** The book that stopped the run, if one did. Everything after it is still a draft. */
  stoppedAt: QueueBook | null;
};

/**
 * Publish the drafts, one at a time, stopping at the first refusal.
 *
 * `publish` is the caller's: it does the request and turns the answer into an ok or a refusal, so
 * this function has no idea what a listing is and can be read as the rule it is. `onProgress` is
 * called after every book, because a seller watching ten books publish needs to see the count move.
 */
export async function publishQueue(
  items: QueueBook[],
  publish: (book: QueueBook) => Promise<PublishAnswer>,
  onProgress?: (items: QueueBook[]) => void,
): Promise<PublishRun> {
  let current = items;
  const published: string[] = [];

  for (const book of draftsInOrder(items)) {
    const answer = await publish(book);
    if (!answer.ok) {
      current = patchBook(current, book.id, { status: "refused", refusal: answer.refusal });
      onProgress?.(current);
      return { items: current, published, stoppedAt: current.find((item) => item.id === book.id) ?? book };
    }
    current = patchBook(current, book.id, { status: "published", refusal: undefined });
    published.push(book.id);
    onProgress?.(current);
  }

  return { items: current, published, stoppedAt: null };
}

/** The event a same-tab write fires: `storage` only reaches the other tabs. */
export const QUEUE_EVENT = "azbakeya:sell-queue";

/**
 * The queue as the page reads it.
 *
 * `useSyncExternalStore` rather than a state copied out of storage in an effect: the server has no
 * session storage, so its snapshot is empty and the first paint cannot disagree with the browser.
 */
export function queueSnapshot(): string {
  try {
    return window.sessionStorage.getItem(QUEUE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function subscribeQueue(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(QUEUE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(QUEUE_EVENT, onChange);
  };
}

export function saveQueue(items: QueueBook[]): void {
  try {
    window.sessionStorage.setItem(QUEUE_KEY, writeQueue(items));
  } catch {
    // A browser that refuses storage still has the drafts: they are rows on the server.
  }
  window.dispatchEvent(new Event(QUEUE_EVENT));
}

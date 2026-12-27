"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

import { SellForm } from "@/components/SellForm";
import { SellQueue, type QueueRun } from "@/components/SellQueue";
import { useLocale } from "@/lib/i18n/use-locale";
import { t } from "@/lib/i18n/dictionary";
import { ApiError, apiMutate } from "@/lib/api";
import { hrefFor } from "@/lib/i18n/locales";
import type { ApiGenre } from "@/lib/live";
import type { BookListing } from "@/data/types";
import type { Locations } from "@/lib/live-locations";
import {
  addBook,
  patchBook,
  publishQueue,
  queueSnapshot,
  readQueue,
  removeBook,
  saveQueue,
  subscribeQueue,
  type PublishAnswer,
  type QueueBook,
} from "@/lib/sell-queue";

/**
 * One selling sitting: the form, and the queue of books added in it.
 *
 * The queue lives here rather than in the form because the form is about one book and the sitting is
 * about all of them. The form reports each book it saves; this keeps the list, saves the row edits
 * straight to their drafts, and publishes them in the order they were added.
 */
export function SellSitting({
  initial,
  locations,
  genres,
  contact,
  homeDistrictId,
  liveCount,
}: {
  initial?: BookListing;
  locations: Locations;
  genres: ApiGenre[];
  contact?: { whatsapp: string | null; facebook: string | null };
  homeDistrictId?: number | null;
  /** How many books this account already has published, as the page found it. */
  liveCount: number;
}) {
  const locale = useLocale();
  const router = useRouter();
  const raw = useSyncExternalStore(subscribeQueue, queueSnapshot, () => "");
  const queue = useMemo(() => readQueue(raw), [raw]);
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<QueueRun | null>(null);

  const drafts = queue.filter((item) => item.status === "draft").length;

  /**
   * A book the form saved joins the sitting - or, when it was already in it, takes the values the
   * form just wrote, so a book edited through its own page comes back to the queue up to date.
   */
  function addSaved(book: QueueBook) {
    const current = readQueue(queueSnapshot());
    const known = current.some((item) => item.id === book.id);
    saveQueue(known ? patchBook(current, book.id, book) : addBook(current, book));
    setRun(null);
  }

  async function publishAll() {
    setBusy(true);
    setRun(null);
    try {
      const result = await publishQueue(
        readQueue(queueSnapshot()),
        async (book): Promise<PublishAnswer> => {
          try {
            await apiMutate(`/api/listings/${book.id}/status`, "POST", { status: "ACTIVE" });
            return { id: book.id, ok: true };
          } catch (cause) {
            const cap = cause instanceof ApiError && /limit|plan/i.test(cause.message);
            return { id: book.id, ok: false, refusal: cap ? "cap" : "listing" };
          }
        },
        (items) => saveQueue(items),
      );
      setRun(result);
      if (result.published.length > 0) router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <SellQueue
        items={queue}
        liveCount={liveCount + (run?.published.length ?? 0)}
        drafts={drafts}
        busy={busy}
        run={run}
        onRemove={(id) => saveQueue(removeBook(readQueue(queueSnapshot()), id))}
        onPublishAll={() => void publishAll()}
        dashboardHref={hrefFor(locale, "/dashboard")}
        sellHref={hrefFor(locale, "/sell")}
      />

      {/* Keyed by the book: moving from a new book to one already added is the same route, so
          without a key the form kept the previous book's state and its "draft saved" card, and the
          book the seller asked to edit never appeared. */}
      <SellForm
        key={initial?.id ?? "new"}
        initial={initial}
        locations={locations}
        genres={genres}
        contact={contact}
        homeDistrictId={homeDistrictId}
        queueCount={drafts}
        addAnother={!initial}
        onSaved={addSaved}
        onOpenQueue={() => document.getElementById("sell-queue")?.scrollIntoView({ behavior: "smooth" })}
      />
    </div>
  );
}

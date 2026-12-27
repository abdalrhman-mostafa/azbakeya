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
  const [rowError, setRowError] = useState<string | null>(null);

  const drafts = queue.filter((item) => item.status === "draft").length;

  function addSaved(book: QueueBook) {
    saveQueue(addBook(readQueue(queueSnapshot()), book));
    setRun(null);
  }

  async function saveRow(id: string, patch: Partial<QueueBook>) {
    setRowError(null);
    const before = readQueue(queueSnapshot()).find((item) => item.id === id);
    saveQueue(patchBook(readQueue(queueSnapshot()), id, patch));
    try {
      await apiMutate(`/api/listings/${id}`, "PATCH", {
        ...(patch.priceEgp !== undefined ? { priceEgp: patch.priceEgp } : {}),
        ...(patch.condition !== undefined ? { condition: patch.condition } : {}),
      });
    } catch {
      // The row is the draft, so a refused edit must not stay on screen as if it had been saved.
      if (before) {
        saveQueue(patchBook(readQueue(queueSnapshot()), id, { priceEgp: before.priceEgp, condition: before.condition }));
      }
      setRowError(t(locale, "sell.queueRowNotSaved"));
    }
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
        rowError={rowError}
        onRemove={(id) => saveQueue(removeBook(readQueue(queueSnapshot()), id))}
        onPrice={(id, priceEgp) => void saveRow(id, { priceEgp })}
        onCondition={(id, condition) => void saveRow(id, { condition })}
        onPublishAll={() => void publishAll()}
        dashboardHref={hrefFor(locale, "/dashboard")}
      />

      <SellForm
        initial={initial}
        locations={locations}
        genres={genres}
        contact={contact}
        homeDistrictId={homeDistrictId}
        queueCount={drafts}
        onSaved={initial ? undefined : addSaved}
        onOpenQueue={() => document.getElementById("sell-queue")?.scrollIntoView({ behavior: "smooth" })}
      />
    </div>
  );
}

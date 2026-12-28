"use client";

import Link from "next/link";

import { useLocale } from "@/lib/i18n/use-locale";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";
import type { PublishRun, QueueBook } from "@/lib/sell-queue";
import { listingTitle } from "@/lib/listing-title";

/**
 * The books added in this sitting.
 *
 * Each row is a draft that already exists on the server, so the row shows what the book is and
 * nothing more: the cover, the title, and where it stands. The rest of the data - price, condition,
 * photos, description, the place - is the publish form's job, and the row hands the seller back to
 * that form for the one book rather than growing a second, thinner copy of it here.
 *
 * The one action publishes them in the order they were added and stops at the first refusal: a
 * queue that carried on past a book the site would not take would leave the seller believing nine
 * books are live when eight are.
 */

export type QueueRun = PublishRun;

export function SellQueue({
  items,
  liveCount,
  drafts,
  busy,
  run,
  onRemove,
  onPublishAll,
  dashboardHref,
  sellHref,
}: {
  items: QueueBook[];
  liveCount: number;
  drafts: number;
  busy: boolean;
  run: QueueRun | null;
  onRemove: (id: string) => void;
  onPublishAll: () => void;
  dashboardHref: string;
  /** The selling page in this language, so a row can open one book in the full form. */
  sellHref: string;
}) {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);

  if (items.length === 0) return null;

  const stopped = run?.stoppedAt ?? null;
  const stoppedReason = stopped
    ? stopped.refusal === "cap"
      ? tr("sell.queueReasonCap")
      : tr("sell.queueReasonListing")
    : null;

  return (
    <section id="sell-queue" className="border border-rule bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[17px] font-bold text-charcoal">{tr("sell.queueTitle")}</h2>
        <p className="t-meta text-muted">{tr("sell.queueLive").replace("{n}", String(liveCount))}</p>
      </div>
      <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-taupe">{tr("sell.queueNote")}</p>

      <ul className="mt-4 divide-y divide-rule">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
            <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden border border-rule bg-cream">
              {item.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- a cover is a remote URL the seller gave
                <img src={item.coverUrl} alt="" className="size-full object-cover" />
              ) : (
                <span className="text-[10px] text-muted">{tr("sell.queueNoCover")}</span>
              )}
            </span>

            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold text-brown">{listingTitle(item.title, locale)}</span>
              <span className="block text-[12px] text-muted">
                {item.status === "published"
                  ? tr("sell.queuePublished")
                  : item.status === "refused"
                    ? tr("sell.queueRefused")
                    : tr("sell.queueDraft")}
                {item.priceEgp !== null && ` · ${item.priceEgp} ${tr("sell.queueCurrency")}`}
              </span>
            </span>

            <div className="flex w-full items-center gap-4 sm:w-auto">
              <Link
                href={`${sellHref}?id=${item.id}`}
                className="text-[12px] font-medium text-brown underline decoration-rule-2 underline-offset-2 transition-colors hover:decoration-brown"
              >
                {tr("sell.queueEdit")}
              </Link>
              <button
                type="button"
                onClick={() => onRemove(item.id)}
                className="text-[12px] text-muted underline transition-colors hover:text-brown"
              >
                {tr("sell.queueRemove")}
              </button>
            </div>
          </li>
        ))}
      </ul>

      {run && (
        <p
          role="status"
          className={cx(
            "mt-3 border px-3 py-2 text-[12.5px] leading-relaxed",
            stopped ? "border-coral/50 bg-coral/8 text-coral" : "border-sage/40 bg-sage/10 text-sage-ink",
          )}
        >
          {stopped
            ? tr("sell.queueStopped")
                .replace("{title}", listingTitle(stopped.title, locale))
                .replace("{reason}", stoppedReason ?? "")
                .replace("{n}", String(run.published.length))
            : tr("sell.queuePublishedAll").replace("{n}", String(run.published.length))}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onPublishAll}
          disabled={busy || drafts === 0}
          className={cx(pillBase, pillSize.md, pill.accent, "disabled:opacity-60")}
        >
          {busy ? tr("sell.queuePublishing") : tr("sell.queuePublishAll").replace("{n}", String(drafts))}
        </button>
        <Link href={dashboardHref} className={cx(pillBase, pillSize.md, pill.oatmeal)}>
          {tr("sell.goDashboard")}
        </Link>
      </div>
    </section>
  );
}

"use client";

import Link from "next/link";

import { useLocale } from "@/lib/i18n/use-locale";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";
import type { PublishRun, QueueBook } from "@/lib/sell-queue";

/**
 * The books added in this sitting.
 *
 * Each row is a draft that already exists on the server, so the price and the condition set here are
 * saved to that draft, not held in the page. The one action publishes them in the order they were
 * added and stops at the first refusal: a queue that carried on past a book the site would not take
 * would leave the seller believing nine books are live when eight are.
 */

export type QueueRun = PublishRun;

/** The four conditions, each with its own word: a value with no label would print a bare API code. */
const CONDITIONS: readonly { value: string; label: StringId }[] = [
  { value: "New", label: "cond.New" },
  { value: "Like New", label: "cond.Like New" },
  { value: "Good", label: "cond.Good" },
  { value: "Acceptable", label: "cond.Acceptable" },
];

export function SellQueue({
  items,
  liveCount,
  drafts,
  busy,
  run,
  rowError,
  onRemove,
  onPrice,
  onCondition,
  onPublishAll,
  dashboardHref,
}: {
  items: QueueBook[];
  liveCount: number;
  drafts: number;
  busy: boolean;
  run: QueueRun | null;
  rowError: string | null;
  onRemove: (id: string) => void;
  onPrice: (id: string, price: number | null) => void;
  onCondition: (id: string, condition: string) => void;
  onPublishAll: () => void;
  dashboardHref: string;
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
        <p className="t-meta text-muted">
          {tr("sell.queueLive").replace("{n}", String(liveCount))}
        </p>
      </div>
      <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-taupe">
        {tr("sell.queueNote")}
      </p>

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
              <span className="block truncate text-[14px] font-semibold text-brown">{item.title}</span>
              <span className="block text-[12px] text-muted">
                {item.status === "published"
                  ? tr("sell.queuePublished")
                  : item.status === "refused"
                    ? tr("sell.queueRefused")
                    : tr("sell.queueDraft")}
              </span>
            </span>

            {/* The title gets the row on a phone and the controls get their own line: at 390 the
                three controls beside the title squeezed it to four letters. */}
            <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
            <label className="flex items-center gap-1.5 text-[12px] text-muted">
              <span className="sr-only">{tr("sell.queuePrice")}</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                defaultValue={item.priceEgp ?? ""}
                onBlur={(event) => {
                  const value = event.target.value.trim();
                  onPrice(item.id, value === "" ? null : Number(value));
                }}
                className="w-20 border border-rule-2 bg-cream px-2 py-1 text-right text-[13px] tabular-nums text-brown focus:border-brown focus:outline-none"
              />
              <span>{tr("sell.queueCurrency")}</span>
            </label>

            <label className="flex items-center gap-1.5 text-[12px] text-muted">
              <span className="sr-only">{tr("sell.queueCondition")}</span>
              <select
                defaultValue={item.condition}
                onChange={(event) => onCondition(item.id, event.target.value)}
                className="border border-rule-2 bg-cream px-2 py-1 text-[13px] text-brown focus:border-brown focus:outline-none"
              >
                {CONDITIONS.map((condition) => (
                  <option key={condition.value} value={condition.value}>
                    {tr(condition.label)}
                  </option>
                ))}
              </select>
            </label>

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

      {rowError && (
        <p role="alert" className="mt-2 text-[12.5px] text-coral">
          {rowError}
        </p>
      )}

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
                .replace("{title}", stopped.title)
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
          {busy
            ? tr("sell.queuePublishing")
            : tr("sell.queuePublishAll").replace("{n}", String(drafts))}
        </button>
        <Link href={dashboardHref} className={cx(pillBase, pillSize.md, pill.oatmeal)}>
          {tr("sell.goDashboard")}
        </Link>
      </div>
    </section>
  );
}

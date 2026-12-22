"use client";

import Link from "next/link";
import { useState } from "react";
import { ExchangeBadge } from "@/components/Badges";
import { BookCover } from "@/components/BookCover";
import { useRouter } from "next/navigation";
import { apiMutate } from "@/lib/api";
import { ArrowRightIcon, SwapIcon } from "@/components/icons";
import type { ExchangeProposal } from "@/data/types";
import { formatDate } from "@/lib/format";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { hrefFor } from "@/lib/i18n/locales";

/** The three filters. The value is what the row carries; the label is the reader's language. */
const TABS = [
  { value: "All", label: "xch.tabAll" },
  { value: "Incoming", label: "xch.tabIncoming" },
  { value: "Outgoing", label: "xch.tabOutgoing" },
] as const satisfies readonly { value: "All" | "Incoming" | "Outgoing"; label: StringId }[];

type Tab = (typeof TABS)[number]["value"];

export function ExchangesClient({ seed }: { seed: ExchangeProposal[] }) {
  const router = useRouter();
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const [items, setItems] = useState(seed);
  const [tab, setTab] = useState<Tab>("All");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  /** Every button here is a real API call; the row only changes when the server agrees. */
  async function act(id: string, action: "accept" | "decline" | "cancel" | "complete", optimistic: ExchangeProposal["status"]) {
    setBusyId(id);
    try {
      await apiMutate(`/api/exchange/proposals/${id}/${action}`, "POST");
      setItems((current) =>
        current.map((item) => (item.id === id ? { ...item, status: optimistic } : item)),
      );
      setError(null);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tr("xch.error"));
    } finally {
      setBusyId(null);
    }
  }

  const visible = items.filter((item) =>
    tab === "All"
      ? true
      : tab === "Incoming"
        ? item.direction === "incoming"
        : item.direction === "outgoing",
  );

  return (
    <div>
      <div className="flex gap-1.5">
        {TABS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            aria-pressed={tab === value}
            className={cx(
              "h-9 rounded-none px-4 text-[13px] font-semibold transition-colors duration-[140ms] ease-out",
              tab === value
                ? "bg-charcoal text-ivory"
                : "bg-oatmeal text-charcoal hover:bg-sand",
            )}
          >
            {tr(label)}
          </button>
        ))}
      </div>

      {error && (
        <p className="mt-4 rounded-none border border-rule bg-white px-4 py-3 text-[12.5px] text-coral">
          {error}
        </p>
      )}

      {visible.length === 0 ? (
        <div className="mt-6 rounded-none bg-oatmeal px-6 py-12 text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-none bg-cream-2 text-brown">
            <SwapIcon size={22} />
          </span>
          <p className="mt-3 text-[15px] font-semibold text-charcoal">
            {tr("xch.emptyTitle")}
          </p>
          <p className="mx-auto mt-1.5 max-w-sm text-[13px] text-taupe">
            {tr("xch.emptyBody")}
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-2.5">
          {visible.map((proposal) => {
            // A row with nothing to do shows no action bar at all: an empty band with a rule over
            // it reads as a rendering fault rather than as "there is nothing to do here".
            const hasActions =
              (proposal.direction === "incoming" && proposal.status === "Pending") ||
              (proposal.direction === "outgoing" && proposal.status === "Pending") ||
              proposal.status === "Accepted";
            return (
              <li
                key={proposal.id}
                className="rounded-none bg-white p-4 border border-rule"
              >
                <div className="flex items-start gap-4">
                  {proposal.targetTone && (
                    <BookCover
                      tone={proposal.targetTone}
                      title={proposal.targetTitle ?? tr("xch.fallbackTitle")}
                      author={proposal.targetAuthor ?? ""}
                      coverUrl={proposal.targetCoverUrl ?? null}
                      isbn={proposal.targetIsbn}
                      size="sm"
                      className="w-14 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-[14.5px] font-semibold text-charcoal">
                        {proposal.targetTitle || tr("xch.fallbackTitle")}
                      </p>
                      <ExchangeBadge status={proposal.status} />
                      <span className="text-[11.5px] text-taupe">
                        {proposal.direction === "incoming" ? tr("xch.from") : tr("xch.to")}{" "}
                        {proposal.counterpartName}
                      </span>
                    </div>
                    <p className="mt-1 text-[13px] text-charcoal/85">
                      {tr("xch.offered")} {proposal.offeredTitle} {tr("xch.by")}{" "}
                      {proposal.offeredAuthor}
                      {proposal.cashDifferenceEgp !== null && (
                        <span className="tabular-nums">
                          {" "}
                          + {proposal.cashDifferenceEgp} {tr("xch.egp")}
                        </span>
                      )}
                    </p>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-taupe">
                      {proposal.message}
                    </p>
                    <p className="mt-1.5 text-[11.5px] text-taupe tabular-nums">
                      {formatDate(proposal.createdAt, locale)}
                    </p>
                  </div>
                </div>

                {hasActions && (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-sand/60 pt-3">
                  {proposal.direction === "incoming" &&
                    proposal.status === "Pending" && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === proposal.id}
                          onClick={() => void act(proposal.id, "accept", "Accepted")}
                          className={cx(pillBase, pillSize.sm, pill.sage)}
                        >
                          {tr("xch.accept")}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === proposal.id}
                          onClick={() => void act(proposal.id, "decline", "Rejected")}
                          className={cx(pillBase, pillSize.sm, pill.coral)}
                        >
                          {tr("xch.reject")}
                        </button>
                      </>
                    )}
                  {proposal.direction === "outgoing" &&
                    proposal.status === "Pending" && (
                      <button
                        type="button"
                        disabled={busyId === proposal.id}
                        onClick={() => void act(proposal.id, "cancel", "Cancelled")}
                        className={cx(pillBase, pillSize.sm, pill.oatmeal)}
                      >
                        {tr("xch.cancel")}
                      </button>
                    )}
                  {proposal.status === "Accepted" && (
                    <>
                      <Link
                        href={hrefFor(locale, "/messages")}
                        className={cx(pillBase, pillSize.sm, pill.oatmeal)}
                      >
                        {tr("xch.arrange")}
                        <ArrowRightIcon size={14} className="rtl:-scale-x-100" />
                      </Link>
                      <button
                        type="button"
                        disabled={busyId === proposal.id}
                        onClick={() => void act(proposal.id, "complete", "Completed")}
                        className={cx(pillBase, pillSize.sm, pill.sage)}
                      >
                        {tr("xch.complete")}
                      </button>
                    </>
                  )}
                </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

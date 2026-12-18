"use client";

import Link from "next/link";
import { useState } from "react";
import { ExchangeBadge } from "@/components/Badges";
import { BookCover } from "@/components/BookCover";
import { useRouter } from "next/navigation";
import { apiMutate } from "@/lib/api";
import { ArrowRightIcon, SwapIcon } from "@/components/icons";
import { bookById } from "@/data/books";
import type { ExchangeProposal } from "@/data/types";
import { formatDate } from "@/lib/format";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";

const TABS = ["All", "Incoming", "Outgoing"] as const;

export function ExchangesClient({ seed }: { seed: ExchangeProposal[] }) {
  const router = useRouter();
  const [items, setItems] = useState(seed);
  const [tab, setTab] = useState<(typeof TABS)[number]>("All");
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
      setError(cause instanceof Error ? cause.message : "That did not go through.");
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
        {TABS.map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => setTab(name)}
            aria-pressed={tab === name}
            className={cx(
              "h-9 rounded-none px-4 text-[13px] font-semibold transition-colors duration-[140ms] ease-out",
              tab === name
                ? "bg-charcoal text-ivory"
                : "bg-oatmeal text-charcoal hover:bg-sand",
            )}
          >
            {name}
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
            No exchange proposals here yet
          </p>
          <p className="mx-auto mt-1.5 max-w-sm text-[13px] text-taupe">
            Open any book listed as Exchange or Sale or Exchange and propose a
            swap from its page.
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-2.5">
          {visible.map((proposal) => {
            const wanted = bookById(proposal.wantedListingId);
            return (
              <li
                key={proposal.id}
                className="rounded-none bg-white p-4 border border-rule"
              >
                <div className="flex items-start gap-4">
                  {wanted && (
                    <BookCover
                      tone={wanted.plateTone}
                      title={wanted.title}
                      titleAr={wanted.titleAr}
                      author={wanted.author}
                      authorAr={wanted.authorAr}
                      coverUrl={wanted.coverUrl}
                      isbn={wanted.isbn}
                      size="sm"
                      className="w-14 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-[14.5px] font-semibold text-charcoal">
                        {wanted?.title ?? "Listing"}
                      </p>
                      <ExchangeBadge status={proposal.status} />
                      <span className="text-[11.5px] text-taupe">
                        {proposal.direction === "incoming" ? "From" : "To"}{" "}
                        {proposal.counterpartName}
                      </span>
                    </div>
                    <p className="mt-1 text-[13px] text-charcoal/85">
                      Offered: {proposal.offeredTitle} by {proposal.offeredAuthor}
                      {proposal.cashDifferenceEgp !== null && (
                        <span className="tabular-nums">
                          {" "}
                          + {proposal.cashDifferenceEgp} EGP
                        </span>
                      )}
                    </p>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-taupe">
                      {proposal.message}
                    </p>
                    <p className="mt-1.5 text-[11.5px] text-taupe tabular-nums">
                      {formatDate(proposal.createdAt)}
                    </p>
                  </div>
                </div>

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
                          Accept
                        </button>
                        <button
                          type="button"
                          disabled={busyId === proposal.id}
                          onClick={() => void act(proposal.id, "decline", "Rejected")}
                          className={cx(pillBase, pillSize.sm, pill.coral)}
                        >
                          Reject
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
                        Cancel proposal
                      </button>
                    )}
                  {proposal.status === "Accepted" && (
                    <>
                      <Link
                        href="/messages"
                        className={cx(pillBase, pillSize.sm, pill.oatmeal)}
                      >
                        Arrange the handover
                        <ArrowRightIcon size={14} />
                      </Link>
                      <button
                        type="button"
                        disabled={busyId === proposal.id}
                        onClick={() => void act(proposal.id, "complete", "Completed")}
                        className={cx(pillBase, pillSize.sm, pill.sage)}
                      >
                        Mark as completed
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

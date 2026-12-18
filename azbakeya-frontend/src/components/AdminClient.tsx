"use client";

import Link from "next/link";
import { useState } from "react";
import { StatusBadge } from "@/components/Badges";
import { ShieldIcon } from "@/components/icons";
import { useLocalList } from "@/components/local-store";
import { useSession } from "@/components/session";
import { bookById } from "@/data/books";
import type { Report } from "@/data/types";
import { formatDate } from "@/lib/format";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";

export function AdminClient({ seed }: { seed: Report[] }) {
  const { user } = useSession();
  const { items, update } = useLocalList<Report>("azbakeya.reports", seed);
  const [filter, setFilter] = useState<"Open" | "All">("Open");

  if (user?.role !== "admin") {
    return (
      <div className="rounded-none bg-white p-8 text-center border border-rule">
        <span className="mx-auto flex size-12 items-center justify-center rounded-none bg-oatmeal text-brown">
          <ShieldIcon size={22} />
        </span>
        <h2 className="mt-3 text-[19px] font-bold text-charcoal">
          Moderation is for admins
        </h2>
        <p className="mx-auto mt-2 max-w-sm text-[13.5px] leading-relaxed text-taupe">
          This page lists reported listings and the hide and restore actions.
          Sign in with an admin account to open it.
        </p>
        <p className="mt-4 text-[11.5px] text-taupe">
          The admin role comes from the account, not from a switch in the browser.
        </p>
      </div>
    );
  }

  const visible = items.filter((report) =>
    filter === "Open" ? report.status === "Open" : true,
  );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5">
          {(["Open", "All"] as const).map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => setFilter(name)}
              aria-pressed={filter === name}
              className={cx(
                "h-9 rounded-none px-4 text-[13px] font-semibold transition-colors duration-[140ms] ease-out",
                filter === name
                  ? "bg-charcoal text-ivory"
                  : "bg-oatmeal text-charcoal hover:bg-sand",
              )}
            >
              {name}
            </button>
          ))}
        </div>
        <Link href="/dashboard" className={cx(pillBase, pillSize.sm, pill.ghost)}>
          Back to dashboard
        </Link>
      </div>

      <ul className="mt-4 space-y-2.5">
        {visible.map((report) => {
          const listing = bookById(report.listingId);
          return (
            <li
              key={report.id}
              className="rounded-none bg-white p-4 border border-rule"
            >
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[14.5px] font-semibold text-charcoal">
                  {listing?.title ?? "Listing removed"}
                </p>
                {listing && <StatusBadge status={listing.status} />}
                <span className="text-[11.5px] text-taupe">
                  Reported by {report.reportedBy} · {formatDate(report.reportedAt)}
                </span>
              </div>
              <p className="mt-1.5 text-[13px] font-medium text-charcoal/85">
                {report.reason}
              </p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-taupe">
                {report.detail}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-sand/60 pt-3">
                {listing && (
                  <Link
                    href={`/books/${listing.id}`}
                    className={cx(pillBase, pillSize.sm, pill.oatmeal)}
                  >
                    Open listing
                  </Link>
                )}
                {report.status !== "Hidden" ? (
                  <button
                    type="button"
                    onClick={() => update(report.id, { status: "Hidden" })}
                    className={cx(pillBase, pillSize.sm, pill.coral)}
                  >
                    Hide listing
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => update(report.id, { status: "Restored" })}
                    className={cx(pillBase, pillSize.sm, pill.sage)}
                  >
                    Restore listing
                  </button>
                )}
                <span className="ml-auto text-[11.5px] text-taupe">
                  {report.status}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

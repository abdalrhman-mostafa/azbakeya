"use client";

import Link from "next/link";
import { useState } from "react";
import { ShieldIcon } from "@/components/icons";
import { ApiError, apiGet, apiMutate } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";
import { has, t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { hrefFor } from "@/lib/i18n/locales";

/** One row of `GET /api/moderation/admin/reports`. */
export type AdminReport = {
  id: string;
  listingId: string;
  listingTitle: string;
  reporterId: string;
  reason: string;
  details: string | null;
  status: string;
  createdAt: string;
  listingStatus: string;
};

const reasonKey: Record<string, string> = {
  PIRATED_COPY: "adm.reason.PIRATED_COPY",
  FAKE_PRICE: "adm.reason.FAKE_PRICE",
  ALREADY_SOLD: "adm.reason.ALREADY_SOLD",
  SPAM: "adm.reason.SPAM",
  INAPPROPRIATE: "adm.reason.INAPPROPRIATE",
};

const statusKey: Record<string, string> = {
  OPEN: "adm.status.OPEN",
  REVIEWED_VALID: "adm.status.REVIEWED_VALID",
  DISMISSED: "adm.status.DISMISSED",
};

export function AdminRefusal() {
  const locale = useLocale();
  return (
    <div className="rounded-none bg-white p-8 text-center border border-rule">
      <span className="mx-auto flex size-12 items-center justify-center rounded-none bg-oatmeal text-brown">
        <ShieldIcon size={22} />
      </span>
      <h2 className="mt-3 text-[19px] font-bold text-charcoal">
        {t(locale, "adm.forAdmins")}
      </h2>
      <p className="mx-auto mt-2 max-w-sm text-[13.5px] leading-relaxed text-taupe">
        {t(locale, "adm.gateBody")}
      </p>
      {has(locale, "adm.roleFromAccount") && (
        <p className="mt-4 text-[11.5px] text-taupe">{t(locale, "adm.roleFromAccount")}</p>
      )}
    </div>
  );
}

export function AdminClient({ initial }: { initial: AdminReport[] }) {
  const locale = useLocale();
  const [reports, setReports] = useState<AdminReport[]>(initial);
  const [filter, setFilter] = useState<"Open" | "All">("Open");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    const body = await apiGet<{ items?: AdminReport[] }>(
      "/api/moderation/admin/reports?status=ALL",
    );
    if (!body) {
      setError(t(locale, "adm.reloadFailed"));
      return;
    }
    setReports(body.items ?? []);
  }

  async function act(report: AdminReport, path: string, payload: unknown) {
    setBusy(report.id);
    setError(null);
    try {
      await apiMutate(path, "POST", payload);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : t(locale, "adm.actionFailed"),
      );
    } finally {
      setBusy(null);
    }
    await reload();
  }

  /** Hiding a listing settles the report it came from, so it leaves the Open queue. */
  async function hideListing(report: AdminReport) {
    const label = reasonKey[report.reason] ? t(locale, reasonKey[report.reason] as StringId) : report.reason;
    setBusy(report.id);
    setError(null);
    try {
      await apiMutate(
        `/api/moderation/admin/listings/${report.listingId}/hide`,
        "POST",
        { reason: `Hidden from a report: ${label}` },
      );
      await apiMutate(
        `/api/moderation/admin/reports/${report.id}/review`,
        "POST",
        { valid: true, reason: `Listing hidden after a ${label} report.` },
      );
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : t(locale, "adm.actionFailed"),
      );
    } finally {
      setBusy(null);
    }
    await reload();
  }

  const visible = reports.filter((report) =>
    filter === "Open" ? report.status === "OPEN" : true,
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
              {name === "Open" ? t(locale, "adm.filterOpen") : t(locale, "adm.filterAll")}
            </button>
          ))}
        </div>
        <Link href={hrefFor("en", "/dashboard")} className={cx(pillBase, pillSize.sm, pill.ghost)}>
          {t(locale, "adm.backToDashboard")}
        </Link>
      </div>

      {error && (
        <p className="mt-3 text-[12.5px] font-medium text-coral" role="alert">
          {error}
        </p>
      )}

      {visible.length === 0 ? (
        <p className="mt-6 rounded-none border border-rule bg-white p-6 text-center text-[13.5px] text-taupe">
          {filter === "Open" ? t(locale, "adm.noOpenReports") : t(locale, "adm.noReportsYet")}
        </p>
      ) : (
        <ul className="mt-4 space-y-2.5">
          {visible.map((report) => {
            const hidden = report.listingStatus === "HIDDEN_UNDER_REVIEW";
            return (
            <li
              key={report.id}
              className="rounded-none bg-white p-4 border border-rule"
            >
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[14.5px] font-semibold text-charcoal">
                  {report.listingTitle || t(locale, "adm.listingRemoved")}
                </p>
                <span className="text-[11.5px] text-taupe">
                  Reported {formatDate(report.createdAt)}
                </span>
              </div>
              <p className="mt-1.5 text-[13px] font-medium text-charcoal/85">
                {reasonKey[report.reason] ? t(locale, reasonKey[report.reason] as StringId) : report.reason}
              </p>
              {report.details && (
                <p className="mt-1 text-[12.5px] leading-relaxed text-taupe">
                  {report.details}
                </p>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-sand/60 pt-3">
                <Link
                  href={hrefFor("en", `/books/${report.listingId}`)}
                  className={cx(pillBase, pillSize.sm, pill.oatmeal)}
                >
                  {t(locale, "adm.openListing")}
                </Link>
                {!hidden && (
                <button
                  type="button"
                  disabled={busy === report.id}
                  onClick={() => hideListing(report)}
                  className={cx(pillBase, pillSize.sm, pill.coral, "disabled:opacity-50")}
                >
                  {t(locale, "adm.hideListing")}
                </button>
                )}
                {hidden && (
                <button
                  type="button"
                  disabled={busy === report.id}
                  onClick={() =>
                    act(
                      report,
                      `/api/moderation/admin/listings/${report.listingId}/restore`,
                      { reason: "Restored by a moderator." },
                    )
                  }
                  className={cx(pillBase, pillSize.sm, pill.sage, "disabled:opacity-50")}
                >
                  {t(locale, "adm.restoreListing")}
                </button>
                )}
                {report.status === "OPEN" && (
                  <>
                    <button
                      type="button"
                      disabled={busy === report.id}
                      onClick={() =>
                        act(report, `/api/moderation/admin/reports/${report.id}/review`, {
                          valid: true,
                          reason: "Report checked and confirmed.",
                        })
                      }
                      className={cx(pillBase, pillSize.sm, pill.ghost, "disabled:opacity-50")}
                    >
                      {t(locale, "adm.markValid")}
                    </button>
                    <button
                      type="button"
                      disabled={busy === report.id}
                      onClick={() =>
                        act(report, `/api/moderation/admin/reports/${report.id}/review`, {
                          valid: false,
                          reason: "Report checked and dismissed.",
                        })
                      }
                      className={cx(pillBase, pillSize.sm, pill.ghost, "disabled:opacity-50")}
                    >
                      {t(locale, "adm.dismiss")}
                    </button>
                  </>
                )}
                <span className="ml-auto text-[11.5px] text-taupe">
                  {statusKey[report.status] ? t(locale, statusKey[report.status] as StringId) : t(locale, "adm.status.unknown")}
                </span>
              </div>
            </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

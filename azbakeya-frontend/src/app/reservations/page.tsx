"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiGet, apiMutate } from "@/lib/api";
import { useSession } from "@/components/session";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { hrefFor } from "@/lib/i18n/locales";
import { formatDate } from "@/lib/format";
import { holdLeft } from "@/lib/reservation";
import { cx, pageTitle, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";

/**
 * Both sides of a hold, in one place.
 *
 * A hold is two people looking at the same twelve hours: the buyer waiting for an answer, and the
 * seller who has to give one. The bell already says a hold happened; this page is where it can be
 * answered, whichever side of it you are on - a buyer lets go, a seller confirms the sale or puts the
 * book back on the shelf. Nothing here is a new rule: every action is the one the book's own page
 * already offers, gathered where both sides can be seen at once.
 */
interface HoldRow {
  listingId: string;
  listingTitle: string;
  counterpartName: string;
  createdAt: string;
  expiresAt: string;
}

export default function ReservationsPage() {
  const locale = useLocale();
  const router = useRouter();
  const { user, hydrated } = useSession();
  const tr = (id: StringId) => t(locale, id);

  const [held, setHeld] = useState<HoldRow[] | null>(null);
  const [waiting, setWaiting] = useState<HoldRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!hydrated || !user) return;
    apiGet<{ held: HoldRow[]; waiting: HoldRow[] }>("/api/reservations").then((answer) => {
      setHeld(answer?.held ?? []);
      setWaiting(answer?.waiting ?? []);
    });
  }, [hydrated, user]);

  useEffect(load, [load]);

  async function act(kind: string, path: string, method: "POST" | "DELETE") {
    setBusy(`${kind}:${path}`);
    setError(null);
    try {
      await apiMutate(path, method);
      load();
      router.refresh();
    } catch {
      setError(tr("reserve.error"));
    } finally {
      setBusy(null);
    }
  }

  if (!hydrated) return null;

  if (!user) {
    return (
      <div className="mx-auto max-w-[900px] px-4 py-16 sm:px-6">
        <h1 className={pageTitle}>{tr("reserve.pageTitle")}</h1>
        <p className="mt-4 max-w-prose text-[14px] leading-relaxed text-brown-2">{tr("reserve.signInToSee")}</p>
        <Link
          href={hrefFor(locale, `/login?next=${encodeURIComponent(hrefFor(locale, "/reservations"))}`)}
          className={cx(pillBase, pillSize.md, pill.accent, "mt-6 inline-flex")}
        >
          {tr("reserve.signIn")}
        </Link>
      </div>
    );
  }

  const when = (iso: string) => formatDate(iso, locale);
  const left = (iso: string) => holdLeft(iso, locale);

  const row = (hold: HoldRow, side: "held" | "waiting") => {
    const cancelKey = `cancel:/api/listings/${hold.listingId}/reservation`;
    const confirmKey = `confirm:/api/listings/${hold.listingId}/reservation/confirm`;
    const releaseKey = `release:/api/listings/${hold.listingId}/reservation/release`;
    return (
      // One column, every line starting at the same edge. The name used to be pushed to the far end
      // of the title's line, which reads as a second column in Arabic: the title, the dates and the
      // buttons were flush with each other and the name sat alone on the opposite edge.
      <li key={hold.listingId} className="border-t border-rule py-4">
        <Link
          href={hrefFor(locale, `/books/${hold.listingId}`)}
          className="text-[15px] font-semibold text-brown hover:underline"
        >
          {hold.listingTitle}
        </Link>
        <p className="t-meta mt-0.5 text-muted">
          {side === "held"
            ? tr("reserve.fromSeller").replace("{name}", hold.counterpartName)
            : tr("reserve.heldBy").replace("{name}", hold.counterpartName)}
        </p>
        <p className="t-meta mt-0.5 text-muted">
          {tr("reserve.reservedAt").replace("{time}", when(hold.createdAt))}
          {" · "}
          {tr("reserve.endsAt").replace("{time}", `${when(hold.expiresAt)} · ${left(hold.expiresAt)}`)}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {side === "held" ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void act("cancel", `/api/listings/${hold.listingId}/reservation`, "DELETE")}
              className={cx(pillBase, pillSize.sm, pill.outline, "disabled:opacity-60")}
            >
              {busy === cancelKey ? tr("reserve.cancelling") : tr("reserve.cancel")}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void act("confirm", `/api/listings/${hold.listingId}/reservation/confirm`, "POST")}
                className={cx(pillBase, pillSize.sm, pill.accent, "disabled:opacity-60")}
              >
                {busy === confirmKey ? tr("reserve.working") : tr("reserve.confirmSale")}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void act("release", `/api/listings/${hold.listingId}/reservation/release`, "POST")}
                className={cx(pillBase, pillSize.sm, pill.outline, "disabled:opacity-60")}
              >
                {busy === releaseKey ? tr("reserve.working") : tr("reserve.release")}
              </button>
            </>
          )}
          <Link href={hrefFor(locale, "/messages")} className={cx(pillBase, pillSize.sm, pill.outline)}>
            {side === "held" ? tr("reserve.messageSeller") : tr("reserve.messageBuyer")}
          </Link>
        </div>
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-[900px] px-4 py-12 sm:px-6">
      <h1 className={pageTitle}>{tr("reserve.pageTitle")}</h1>
      <p className="mt-4 max-w-prose text-[14px] leading-relaxed text-brown-2">{tr("reserve.pageLead")}</p>
      {error && (
        <p role="alert" className="mt-4 text-[12.5px] text-accent">
          {error}
        </p>
      )}

      <section className="mt-10">
        <h2 className={sectionTitle}>{tr("reserve.heldSection")}</h2>
        {held === null ? null : held.length === 0 ? (
          <p className="t-prose mt-3 text-muted">{tr("reserve.heldEmpty")}</p>
        ) : (
          <ul className="mt-3">{held.map((hold) => row(hold, "held"))}</ul>
        )}
      </section>

      <section className="mt-10">
        <h2 className={sectionTitle}>{tr("reserve.waitingSection")}</h2>
        {waiting === null ? null : waiting.length === 0 ? (
          <p className="t-prose mt-3 text-muted">{tr("reserve.waitingEmpty")}</p>
        ) : (
          <ul className="mt-3">{waiting.map((hold) => row(hold, "waiting"))}</ul>
        )}
      </section>
    </div>
  );
}

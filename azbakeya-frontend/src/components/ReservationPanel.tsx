"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError, apiGet, apiMutate } from "@/lib/api";
import { useSession } from "@/components/session";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { holdClock, holdLeft } from "@/lib/reservation";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";
import type { BookListing } from "@/data/types";
import { hrefFor } from "@/lib/i18n/locales";

/**
 * The hold, on the book's own page, for whoever is looking at it.
 *
 * A buyer who can reserve gets the button here, above Contact seller, because holding the copy is
 * the thing that comes first. The holder gets the time left and a way to let go. The seller gets
 * the two answers the spec asks for: confirm the sale, or release the hold. Everyone else gets
 * nothing: the page already says the book is reserved.
 *
 * The count of the reader's own holds is read once, so the button can say "2 of 2" before the
 * click rather than refusing after it.
 */
export function ReservationPanel({ book }: { book: BookListing }) {
  const { user, hydrated } = useSession();
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const router = useRouter();

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [holds, setHolds] = useState<{ count: number; cap: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const hold = book.hold ?? null;
  const seller = user !== null && user.id === book.sellerId;
  const holder = hold?.mine === true;

  // The reader's own live holds, for the "2 of 2" line.
  useEffect(() => {
    if (!hydrated || !user || seller) return;
    let live = true;
    apiGet<{ count: number; cap: number }>("/api/reservations/mine").then((value) => {
      if (live && value) setHolds({ count: value.count, cap: value.cap });
    });
    return () => {
      live = false;
    };
  }, [hydrated, user, seller, book.id]);

  // A countdown that does not need a reload. A minute is fine: the hold is measured in hours.
  useEffect(() => {
    if (!hold?.expiresAt) return;
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [hold?.expiresAt]);

  async function run(kind: string, path: string, method: "POST" | "DELETE", body?: unknown) {
    setBusy(kind);
    setError(null);
    try {
      await apiMutate(path, method, body);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : tr("reserve.error"));
    } finally {
      setBusy(null);
    }
  }

  if (!hydrated) return null;

  /* ------------------------------------------------------------ a book on sale */
  if (book.status === "Active") {
    // A shop with more than one copy keeps selling over the counter; a hold on the listing would
    // take the whole shelf off the site, so the button is not offered there.
    if (seller || book.quantity !== 1) return null;

    if (!user) {
      return (
        <Link
          href={hrefFor(locale, `/login?next=${hrefFor(locale, `/books/${book.id}`)}`)}
          className={cx(pillBase, pillSize.lg, pill.accent, "w-full")}
        >
          {tr("reserve.signIn")}
        </Link>
      );
    }

    const atCap = holds !== null && holds.count >= holds.cap;
    return (
      <div>
        <button
          type="button"
          disabled={busy !== null || atCap}
          onClick={() => void run("reserve", `/api/listings/${book.id}/reservation`, "POST")}
          className={cx(pillBase, pillSize.lg, pill.accent, "w-full disabled:opacity-60")}
        >
          {busy === "reserve" ? tr("reserve.reserving") : tr("reserve.button")}
        </button>
        {atCap && (
          <p className="t-meta mt-2 text-muted">
            {tr("reserve.capReached")
              .replace("{count}", String(holds?.count ?? 0))
              .replace("{cap}", String(holds?.cap ?? 2))}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-2 text-[12.5px] text-accent">
            {error}
          </p>
        )}
      </div>
    );
  }

  /* ------------------------------------------------------- a book already held */
  if (book.status !== "Reserved" || hold === null) return null;

  const timeLeft = hold.expiresAt ? holdLeft(hold.expiresAt, locale, now) : null;
  const until = hold.expiresAt ? holdClock(hold.expiresAt) : null;

  if (holder) {
    return (
      <div className="border border-brown/25 bg-oatmeal px-4 py-4">
        <p className="text-[13.5px] font-semibold text-brown">
          {tr("reserve.heldUntil").replace("{time}", until ?? "")}
        </p>
        {timeLeft && (
          <p className="t-meta mt-1 text-muted">{tr("reserve.left").replace("{time}", timeLeft)}</p>
        )}
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void run("cancel", `/api/listings/${book.id}/reservation`, "DELETE")}
          className={cx(pillBase, pillSize.md, pill.outline, "mt-3 w-full disabled:opacity-60")}
        >
          {busy === "cancel" ? tr("reserve.cancelling") : tr("reserve.cancel")}
        </button>
        {error && (
          <p role="alert" className="mt-2 text-[12.5px] text-accent">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (seller && hold.kind === "RESERVATION") {
    const who = hold.buyerName
      ? tr("reserve.sellerHeld").replace("{name}", hold.buyerName).replace("{time}", timeLeft ?? "")
      : tr("reserve.sellerHeldNoName").replace("{time}", timeLeft ?? "");

    return (
      <div className="border border-brown/25 bg-oatmeal px-4 py-4">
        <p className="text-[13.5px] font-semibold text-brown">{who}</p>
        {until && (
          <p className="t-meta mt-1 text-muted">{tr("reserve.until").replace("{time}", until)}</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run("confirm", `/api/listings/${book.id}/reservation/confirm`, "POST")}
            className={cx(pillBase, pillSize.md, pill.accent, "flex-1 disabled:opacity-60")}
          >
            {busy === "confirm" ? tr("reserve.working") : tr("reserve.confirmSale")}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run("release", `/api/listings/${book.id}/reservation/release`, "POST")}
            className={cx(pillBase, pillSize.md, pill.outline, "flex-1 disabled:opacity-60")}
          >
            {busy === "release" ? tr("reserve.working") : tr("reserve.release")}
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-[12.5px] text-accent">
            {error}
          </p>
        )}
      </div>
    );
  }

  // The seller's own hold has no buyer and no timer: one button puts it back on the shelf.
  if (seller && hold.kind === "SELLER") {
    return (
      <div className="border border-brown/25 bg-oatmeal px-4 py-4">
        <p className="text-[13.5px] font-semibold text-brown">{tr("reserve.sellerOwnHold")}</p>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() =>
            void run("release", `/api/listings/${book.id}/status`, "POST", { status: "ACTIVE" })
          }
          className={cx(pillBase, pillSize.md, pill.outline, "mt-3 w-full disabled:opacity-60")}
        >
          {busy === "release" ? tr("reserve.working") : tr("reserve.release")}
        </button>
        {error && (
          <p role="alert" className="mt-2 text-[12.5px] text-accent">
            {error}
          </p>
        )}
      </div>
    );
  }

  return null;
}

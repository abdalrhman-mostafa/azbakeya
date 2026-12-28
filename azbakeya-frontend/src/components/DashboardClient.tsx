"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Modal } from "@/components/Modal";
import { StatusBadge } from "@/components/Badges";
import { BookCover } from "@/components/BookCover";
import {
  ArrowForwardIcon,
  BookIcon,
  EyeIcon,
  HeartIcon,
  MessageIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from "@/components/icons";
import { apiMutate } from "@/lib/api";
import { useRouter } from "next/navigation";
import type { BookListing, ListingStatus } from "@/data/types";
import { formatCount, formatDate } from "@/lib/format";
import { holdClock, holdLeft } from "@/lib/reservation";
import type { SellerNumbers } from "@/lib/live";
import { cx, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { hrefFor } from "@/lib/i18n/locales";
import { listingTitle } from "@/lib/listing-title";

// The moves the seller may actually make, matching ListingTransitions in the API. The dashboard used
// to offer Hide, which no seller-assignable status exists for (pressing it sent ACTIVE while the row
// was ACTIVE and the API answered 409), and to offer Publish on a sold listing, which the API
// refuses outright. A button the server will reject is worse than no button.
const NEXT_STATUS: Partial<Record<ListingStatus, ListingStatus[]>> = {
  Draft: ["Active"],
  Active: ["Reserved", "Sold"],
  Reserved: ["Active", "Sold"],
  Expired: ["Active"],
};

// Delete is EXPIRED under the hood, and only these statuses may become EXPIRED: a sold or
// exchanged listing has no moves at all, so offering Delete there is a button the server refuses.
const CAN_DELETE: ListingStatus[] = ["Draft", "Active", "Reserved"];

const API_STATUS: Record<string, string> = {
  Active: "ACTIVE",
  Reserved: "RESERVED",
  Sold: "SOLD",
  Expired: "EXPIRED",
};

export function DashboardClient({
  seed,
  numbers,
}: {
  seed: BookListing[];
  numbers: SellerNumbers;
}) {
  const router = useRouter();
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const [items, setItems] = useState<BookListing[]>(seed);
  const [failure, setFailure] = useState<string | null>(null);

  /** Status changes are real API calls; the row only moves when the server agrees. */
  async function changeStatus(id: string, status: ListingStatus, apiStatus: string) {
    try {
      await apiMutate(`/api/listings/${id}/status`, "POST", { status: apiStatus });
      setItems((current) =>
        current.map((item) => (item.id === id ? { ...item, status } : item)),
      );
      setFailure(null);
      router.refresh();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : tr("dash.statusFailed"));
    }
  }
  const [pendingDelete, setPendingDelete] = useState<BookListing | null>(null);
  // A book someone is holding can still be sold over the counter. The seller is asked once, and the
  // question names the hold so it is a decision and not a surprise for the buyer.
  const [pendingSold, setPendingSold] = useState<BookListing | null>(null);

  /** Confirm the sale to the holder, or let the hold go: both are the reservation endpoints. */
  async function reservationAction(id: string, action: "confirm" | "release") {
    try {
      await apiMutate(`/api/listings/${id}/reservation/${action}`, "POST");
      setFailure(null);
      router.refresh();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : tr("reserve.error"));
    }
  }

  // Removed rows are the ones the person deleted: they stay, so the listing can be published
  // again, but they belong at the end of the list rather than at the top of it.
  const sorted = useMemo(
    () => [...items].sort((a, b) => Number(a.status === "Expired") - Number(b.status === "Expired")),
    [items],
  );

  const metrics = useMemo(() => {
    const active = items.filter((item) => item.status === "Active").length;
    const reserved = items.filter((item) => item.status === "Reserved").length;
    const sold = items.filter((item) => item.status === "Sold").length;
    const favorites = items.reduce((sum, item) => sum + item.favoriteCount, 0);
    // The store totals come from the numbers endpoint, which counts every listing the seller has;
    // the page itself only holds the first 60, so adding up what is on screen would undercount.
    const views = numbers.views || items.reduce((sum, item) => sum + item.views, 0);
    return { active, reserved, sold, favorites, views, contacts: numbers.contacts };
  }, [items, numbers]);

  return (
    <div>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Metric label={tr("dash.metricActive")} value={metrics.active} icon={<BookIcon size={17} />} />
        <Metric label={tr("dash.statusReserved")} value={metrics.reserved} icon={<BookIcon size={17} />} />
        <Metric label={tr("dash.statusSold")} value={metrics.sold} icon={<BookIcon size={17} />} />
        <Metric label={tr("dash.metricFavorites")} value={metrics.favorites} icon={<HeartIcon size={17} />} />
        <Metric label={tr("dash.metricViews")} value={metrics.views} icon={<EyeIcon size={17} />} />
        <Metric
          label={tr("dash.metricContacts")}
          value={metrics.contacts}
          icon={<MessageIcon size={17} />}
        />
      </ul>

      {failure && (
        <p role="alert" className="mb-4 border border-coral/40 bg-coral/8 px-3 py-2 text-[12.5px] leading-relaxed text-coral">
          {failure}
        </p>
      )}

      <section className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className={sectionTitle}>{tr("dash.listTitle")}</h2>
          <Link href={hrefFor(locale, "/sell")} className={cx(pillBase, pillSize.md, pill.coral)}>
            <PlusIcon size={16} />
            {tr("dash.createListing")}
          </Link>
        </div>

        <ul className="mt-4 space-y-2.5">
          {sorted.map((listing) => {
            const nextStatuses = NEXT_STATUS[listing.status] ?? [];
            const canDelete = CAN_DELETE.includes(listing.status);
            return (
              <li
                key={listing.id}
                className="rounded-none bg-white p-4 border border-rule"
              >
                <div className="flex items-start gap-4">
                  <BookCover
                    tone={listing.plateTone}
                    title={listingTitle(listing.title, locale)}
                    titleAr={listing.titleAr}
                    author={listing.author}
                    authorAr={listing.authorAr}
                    coverUrl={listing.coverUrl}
                    isbn={listing.isbn}
                    size="sm"
                    className="w-14 shrink-0"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={hrefFor(locale, `/books/${listing.id}`)}
                        className="truncate text-[14.5px] font-semibold text-charcoal hover:underline"
                      >
                        {listingTitle(listing.title, locale)}
                      </Link>
                      <StatusBadge
                        status={listing.status}
                        label={
                          listing.status === "Expired"
                            ? tr("dash.statusRemoved")
                            : listing.status === "Reserved"
                              ? tr("dash.statusReserved")
                              : undefined
                        }
                      />
                    </div>
                    <p className="mt-0.5 truncate text-[12.5px] text-author">
                      {listing.author}
                    </p>
                    <p className="mt-1.5 text-[12.5px] text-taupe tabular-nums">
                      {listing.priceEgp === null
                        ? tr("dash.exchangeOnly")
                        : `${listing.priceAsEntered} ${tr("dash.priceUnit")}`}{" "}
                      · {copiesLabel(listing.quantity, tr)} ·{" "}
                      {tr("dash.listedOn").replace("{date}", listedDate(listing.listedAt, locale))}
                    </p>
                    {listing.hold && listing.status === "Reserved" && (
                      <p className="mt-1 text-[12px] font-medium text-brown-2">
                        {listing.hold.buyerName
                          ? tr("dash.heldBy")
                              .replace("{name}", listing.hold.buyerName)
                              .replace(
                                "{time}",
                                listing.hold.expiresAt
                                  ? holdLeft(listing.hold.expiresAt, locale)
                                  : "",
                              )
                          : tr("reserve.sellerHeldNoName").replace(
                              "{time}",
                              listing.hold.expiresAt
                                ? holdLeft(listing.hold.expiresAt, locale)
                                : "",
                            )}
                      </p>
                    )}
                    <p className="mt-1 flex items-center gap-3 text-[12px] text-taupe tabular-nums">
                      <span className="flex items-center gap-1">
                        <EyeIcon size={13} />
                        {formatCount(listing.views)}
                      </span>
                      <span className="flex items-center gap-1">
                        <HeartIcon size={13} />
                        {formatCount(listing.favoriteCount)}
                      </span>
                      <span
                        className="flex items-center gap-1"
                        title="Buyers who opened your WhatsApp or Facebook contact from this listing"
                      >
                        <MessageIcon size={13} />
                        {formatCount(numbers.byListing[listing.id]?.contacts ?? 0)}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-sand/60 pt-3.5">
                  {nextStatuses.map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => {
                        // Selling a book someone is holding is allowed, but it costs the buyer a
                        // wasted trip if it is a mistake, so it is asked once and named.
                        if (status === "Sold" && listing.hold?.kind === "RESERVATION") {
                          setPendingSold(listing);
                          return;
                        }
                        void changeStatus(listing.id, status, API_STATUS[status] ?? "ACTIVE");
                      }}
                      className={cx(
                        pillBase,
                        pillSize.sm,
                        status === "Sold"
                          ? pill.slate
                          : status === "Reserved"
                            ? pill.oatmeal
                            : pill.oatmeal,
                      )}
                    >
                      {labelFor(status, tr)}
                    </button>
                  ))}

                  {listing.status === "Reserved" && listing.hold?.kind === "RESERVATION" && (
                    <>
                      <button
                        type="button"
                        onClick={() => void reservationAction(listing.id, "confirm")}
                        className={cx(pillBase, pillSize.sm, pill.accent)}
                      >
                        {tr("dash.confirmSale")}
                      </button>
                      <button
                        type="button"
                        onClick={() => void reservationAction(listing.id, "release")}
                        className={cx(pillBase, pillSize.sm, pill.ghost)}
                      >
                        {tr("dash.releaseHold")}
                      </button>
                    </>
                  )}

                  <Link
                    href={hrefFor(locale, `/sell?id=${listing.id}`)}
                    className={cx(pillBase, pillSize.sm, pill.ghost)}
                  >
                    <PencilIcon size={14} />
                    {tr("dash.edit")}
                  </Link>

                  <Link
                    href={hrefFor(locale, `/books/${listing.id}`)}
                    className={cx(pillBase, pillSize.sm, pill.ghost)}
                  >
                    {tr("dash.view")}
                    <ArrowForwardIcon size={14} />
                  </Link>

                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setPendingDelete(listing)}
                      className={cx(
                        pillBase,
                        pillSize.sm,
                        "ml-auto text-coral hover:bg-coral/10",
                      )}
                    >
                      <TrashIcon size={14} />
                      {tr("dash.delete")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <Modal
        open={pendingSold !== null}
        onClose={() => setPendingSold(null)}
        title={tr("dash.soldWhileHeldTitle")}
        description={tr("dash.soldWhileHeldBody").replace(
          "{time}",
          pendingSold?.hold?.expiresAt ? holdClock(pendingSold.hold.expiresAt) : "",
        )}
        size="sm"
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setPendingSold(null)}
              className={cx(pillBase, pillSize.md, pill.oatmeal, "flex-1")}
            >
              {tr("dash.keepListing")}
            </button>
            <button
              type="button"
              onClick={() => {
                const sold = pendingSold;
                setPendingSold(null);
                if (sold) void changeStatus(sold.id, "Sold", "SOLD");
              }}
              className={cx(pillBase, pillSize.md, pill.accent, "flex-1")}
            >
              {tr("dash.markSoldAnyway")}
            </button>
          </div>
        }
      />

      <Modal
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title={tr("dash.deleteTitle")}
        description={tr("dash.deleteBody")}
        size="sm"
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setPendingDelete(null)}
              className={cx(pillBase, pillSize.md, pill.oatmeal, "flex-1")}
            >
              {tr("dash.keepListing")}
            </button>
            <button
              type="button"
              onClick={() => {
                if (pendingDelete) {
                  void changeStatus(pendingDelete.id, "Expired", "EXPIRED");
                }
                setPendingDelete(null);
              }}
              className={cx(pillBase, pillSize.md, pill.coral, "flex-1")}
            >
              {tr("dash.deleteListing")}
            </button>
          </div>
        }
      />
    </div>
  );
}

// The copy word follows the number in Arabic, and English has only two forms, so the four
// Arabic buckets are spelled out here rather than through a plural library.
function copiesLabel(n: number, tr: (id: StringId) => string): string {
  if (n === 1) return tr("dash.copyOne");
  if (n === 2) return tr("dash.copyTwo");
  if (n >= 3 && n <= 10) return tr("dash.copyFew").replace("{n}", String(n));
  return tr("dash.copyMany").replace("{n}", String(n));
}

const AR_MONTHS = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
];

/** English keeps the date it always had; Arabic spells the month in Cairo time, like the rest. */
function listedDate(iso: string, locale: string): string {
  if (locale !== "ar") return formatDate(iso);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")} ${AR_MONTHS[Number(get("month")) - 1]} ${get("year")}`;
}

function labelFor(status: ListingStatus, tr: (id: StringId) => string): string {
  switch (status) {
    case "Active":
      return tr("dash.publish");
    case "Reserved":
      return tr("dash.markReserved");
    case "Sold":
      return tr("dash.markSold");
    case "Hidden":
      return tr("dash.hide");
    default:
      return status;
  }
}

function Metric({
  label,
  value,
  icon,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
}) {
  return (
    <li className="rounded-none bg-white p-4 border border-rule">
      <span className="flex size-9 items-center justify-center rounded-none bg-oatmeal text-brown">
        {icon}
      </span>
      <p className="mt-3 text-[24px] leading-none font-bold text-charcoal tabular-nums">
        {formatCount(value)}
      </p>
      <p className="mt-1.5 text-[12px] text-taupe">{label}</p>
    </li>
  );
}

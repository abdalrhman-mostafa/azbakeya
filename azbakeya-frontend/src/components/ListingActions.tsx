"use client";

import { apiMutate } from "@/lib/api";

import Link from "next/link";
import { useState } from "react";
import { FavoriteButton } from "@/components/FavoriteButton";
import { Modal } from "@/components/Modal";
import { FacebookMark, WhatsAppMark } from "@/components/brand-icons";
import { ArrowRightIcon, CheckIcon, FlagIcon, SwapIcon } from "@/components/icons";
import { useLocalList } from "@/components/local-store";
import { BOOKS } from "@/data/books";
import type { BookListing, ExchangeProposal, Seller } from "@/data/types";
import { cx, field, label, pill, pillBase, pillSize } from "@/lib/ui";

export function ListingActions({
  book,
  seller,
}: {
  book: BookListing;
  seller: Seller;
}) {
  const [contactOpen, setContactOpen] = useState(false);
  const [exchangeOpen, setExchangeOpen] = useState(false);

  return (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={() => setContactOpen(true)}
        className={cx(pillBase, pillSize.lg, pill.accent, "w-full")}
      >
        Contact Seller
        <ArrowRightIcon size={17} />
      </button>

      {book.listingType !== "For Sale" && (
        <button
          type="button"
          onClick={() => setExchangeOpen(true)}
          className={cx(
            pillBase,
            pillSize.lg,
            "w-full bg-coral/15 text-[#b94f52] hover:bg-coral/22",
          )}
        >
          <SwapIcon size={17} />
          Propose an Exchange
        </button>
      )}

      <FavoriteButton
        listingId={book.id}
        title={book.title}
        variant="pill"
        className="w-full"
      />

      <ContactDialog
        open={contactOpen}
        onClose={() => setContactOpen(false)}
        book={book}
        seller={seller}
      />
      <ExchangeDialog
        open={exchangeOpen}
        onClose={() => setExchangeOpen(false)}
        book={book}
        seller={seller}
      />
    </div>
  );
}

function ContactDialog({
  open,
  onClose,
  book,
  seller,
}: {
  open: boolean;
  onClose: () => void;
  book: BookListing;
  seller: Seller;
}) {
  const waNumber = (seller.whatsapp ?? "").replace(/[^0-9]/g, "");
  const priceLine = book.priceAsEntered
    ? `${book.priceAsEntered} EGP`
    : "an exchange";
  const waHref = `https://wa.me/${waNumber}?text=${encodeURIComponent(
    `Hi ${seller.name}, I saw your listing for ${book.title} on Azbakeya (${priceLine}). Is it still available?`,
  )}`;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Contact ${seller.name}`}
      description="Azbakeya takes no payment and no commission. You agree the price and the handover directly with the seller."
    >
      <ul className="space-y-2.5">
        {waNumber && (
          <li>
            <a
              href={waHref}
              target="_blank"
              rel="noreferrer noopener"
              className="flex items-center gap-3 rounded-none bg-sage/12 p-4 transition-colors duration-[140ms] ease-out hover:bg-sage/18"
            >
              <span className="flex size-10 items-center justify-center rounded-none bg-sage text-white">
                <WhatsAppMark size={19} />
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold text-charcoal">
                  Message on WhatsApp
                </span>
                <span className="block truncate text-[12.5px] text-taupe tabular-nums">
                  {seller.whatsapp}
                </span>
              </span>
              <ArrowRightIcon size={17} className="ml-auto text-taupe" />
            </a>
          </li>
        )}

        {seller.facebook && (
          <li>
            <a
              href={`https://${seller.facebook}`}
              target="_blank"
              rel="noreferrer noopener"
              className="flex items-center gap-3 rounded-none bg-slate/10 p-4 transition-colors duration-[140ms] ease-out hover:bg-slate/16"
            >
              <span className="flex size-10 items-center justify-center rounded-none bg-slate text-white">
                <FacebookMark size={19} />
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold text-charcoal">
                  Message on Facebook
                </span>
                <span className="block truncate text-[12.5px] text-taupe">
                  {seller.facebook}
                </span>
              </span>
              <ArrowRightIcon size={17} className="ml-auto text-taupe" />
            </a>
          </li>
        )}
      </ul>

      <p className="mt-4 rounded-none bg-oatmeal px-4 py-3 text-[12.5px] leading-relaxed text-taupe">
        The seller set this price. It is shown here exactly as they entered it
        and Azbakeya never changes it.
      </p>
    </Modal>
  );
}

function ExchangeDialog({
  open,
  onClose,
  book,
  seller,
}: {
  open: boolean;
  onClose: () => void;
  book: BookListing;
  seller: Seller;
}) {
  const { add } = useLocalList<ExchangeProposal>("azbakeya.exchanges", []);
  const myBooks = BOOKS.filter(
    (b) => b.sellerId === "s1" && b.status === "Active",
  );
  const [offeredId, setOfferedId] = useState(myBooks[0]?.id ?? "");
  const [difference, setDifference] = useState("");
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);

  const offered = myBooks.find((b) => b.id === offeredId);

  function send() {
    if (!offered) return;
    add({
      id: `ex-local-${Date.now()}`,
      direction: "outgoing",
      wantedListingId: book.id,
      offeredTitle: offered.title,
      offeredAuthor: offered.author,
      cashDifferenceEgp: difference ? Number(difference) : null,
      message: message.trim() || "No message added.",
      status: "Pending",
      createdAt: new Date().toISOString(),
      counterpartName: seller.name,
    });
    setSent(true);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Propose an exchange with ${seller.name}`}
      description={`You are offering a book for ${book.title}. Both sides arrange the swap directly.`}
    >
      {sent ? (
        <div className="text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-none bg-sage/15 text-sage-ink">
            <CheckIcon size={22} />
          </span>
          <p className="mt-3 text-[15px] font-semibold text-charcoal">
            Proposal sent to {seller.name}
          </p>
          <p className="mt-1.5 text-[13px] text-taupe">
            It is waiting under Exchanges until they answer.
          </p>
          <Link
            href="/exchanges"
            className={cx(pillBase, pillSize.md, pill.oatmeal, "mt-5")}
          >
            View my exchanges
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label htmlFor="offered-book" className={label}>
              Book you offer
            </label>
            <select
              id="offered-book"
              value={offeredId}
              onChange={(event) => setOfferedId(event.target.value)}
              className={field}
            >
              {myBooks.map((mine) => (
                <option key={mine.id} value={mine.id}>
                  {mine.title} · {mine.condition}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="difference" className={label}>
              Cash difference in EGP (optional)
            </label>
            <input
              id="difference"
              type="number"
              inputMode="numeric"
              min={0}
              value={difference}
              onChange={(event) => setDifference(event.target.value)}
              placeholder="0"
              className={cx(field, "tabular-nums")}
            />
          </div>

          <div>
            <label htmlFor="exchange-message" className={label}>
              Message
            </label>
            <textarea
              id="exchange-message"
              rows={3}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Tell them about the copy you are offering"
              className={field}
            />
          </div>

          <button
            type="button"
            onClick={send}
            disabled={!offered}
            className={cx(pillBase, pillSize.lg, pill.coral, "w-full")}
          >
            Send Exchange Proposal
          </button>
        </div>
      )}
    </Modal>
  );
}

export function ReportListingLink({ book }: { book: BookListing }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("Wrong price");
  const [detail, setDetail] = useState("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  // The API takes a fixed set of reasons; the labels stay as the UI writes them.
  const REASONS: Record<string, string> = {
    "Wrong price": "FAKE_PRICE",
    "Suspected counterfeit": "PIRATED_COPY",
    "Duplicate listing": "SPAM",
    "Book already sold": "ALREADY_SOLD",
    "Prohibited item": "INAPPROPRIATE",
    "Something else": "INAPPROPRIATE",
  };

  async function submitReport() {
    setSending(true);
    try {
      await apiMutate("/api/moderation/reports", "POST", {
        listingId: book.id,
        reason: REASONS[reason] ?? "INAPPROPRIATE",
        details: detail.trim() || reason,
      });
      setSent(true);
      setFailure(null);
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "The report did not send.");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 text-[12.5px] text-taupe transition-colors duration-[140ms] ease-out hover:text-coral"
      >
        <FlagIcon size={14} />
        Report Listing
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Report this listing"
        description="Moderators review every report. The seller is not told who reported them."
        size="sm"
      >
        {sent ? (
          <div className="text-center">
            <span className="mx-auto flex size-12 items-center justify-center rounded-none bg-sage/15 text-sage-ink">
              <CheckIcon size={22} />
            </span>
            <p className="mt-3 text-[14.5px] font-semibold text-charcoal">
              Report filed
            </p>
            <p className="mt-1.5 text-[13px] text-taupe">
              {book.title} is now in the moderation queue.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label htmlFor="report-reason" className={label}>
                Reason
              </label>
              <select
                id="report-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                className={field}
              >
                {[
                  "Wrong price",
                  "Suspected counterfeit",
                  "Duplicate listing",
                  "Book already sold",
                  "Prohibited item",
                  "Something else",
                ].map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="report-detail" className={label}>
                What is wrong
              </label>
              <textarea
                id="report-detail"
                rows={3}
                value={detail}
                onChange={(event) => setDetail(event.target.value)}
                placeholder="Add anything a moderator should know"
                className={field}
              />
            </div>
            <button
              type="button"
              disabled={sending}
              onClick={() => void submitReport()}
              className={cx(pillBase, pillSize.md, pill.coral, "w-full")}
            >
              Send report
            </button>
          </div>
        )}
      </Modal>
    </>
  );
}

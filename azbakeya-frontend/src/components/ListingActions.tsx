"use client";

import { ApiError, apiMutate } from "@/lib/api";

import Link from "next/link";
import { useState } from "react";
import { FavoriteButton } from "@/components/FavoriteButton";
import { Modal } from "@/components/Modal";
import { FacebookMark, WhatsAppMark } from "@/components/brand-icons";
import { ArrowRightIcon, CheckIcon, FlagIcon, SwapIcon } from "@/components/icons";
import { useLocalList } from "@/components/local-store";
import { BOOKS } from "@/data/books";
import type { BookListing, ExchangeProposal, Seller } from "@/data/types";
import { contactMessage, facebookHref, whatsAppHref } from "@/lib/contact";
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
  const [starting, setStarting] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const message = contactMessage(seller.name, book.title, book.priceAsEntered || null);
  const waHref = whatsAppHref(seller.whatsapp, message);
  const fbHref = facebookHref(seller.facebook);
  const hasContact = Boolean(waHref || fbHref);

  // The honest path when a seller has set neither channel: the listing is real, the contact is
  // simply not there, and the buyer is told so with a way forward instead of an empty dialog.
  async function messageOnAzbakeya() {
    setStarting(true);
    try {
      const started = await apiMutate<{ id: string }>("/api/chat/conversations", "POST", {
        listingId: book.id,
      });
      window.location.href = started?.id ? `/messages?c=${started.id}` : "/messages";
    } catch (cause) {
      setChatError(
        cause instanceof ApiError && cause.status === 401
          ? "Sign in to message the seller here on Azbakeya."
          : "The message thread could not start. Try again, or open the seller's profile.",
      );
      setStarting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Contact ${seller.name}`}
      description="Azbakeya takes no payment and no commission. You agree the price and the handover directly with the seller."
    >
      {hasContact ? (
        <ul className="space-y-2.5">
          {waHref && (
            <li>
              <a
                href={waHref}
                target="_blank"
                rel="noreferrer noopener"
                className="flex items-center gap-3 bg-cream px-4 py-4 transition-colors duration-[140ms] ease-out hover:bg-oatmeal"
              >
                <span className="flex size-10 items-center justify-center bg-accent text-cream-2">
                  <WhatsAppMark size={19} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-semibold text-brown">
                    Message on WhatsApp
                  </span>
                  <span className="block truncate text-[12.5px] text-muted tabular-nums">
                    {seller.whatsapp}
                  </span>
                </span>
                <ArrowRightIcon size={17} className="ml-auto text-muted" />
              </a>
            </li>
          )}

          {fbHref && (
            <li>
              <a
                href={fbHref}
                target="_blank"
                rel="noreferrer noopener"
                className="flex items-center gap-3 bg-cream px-4 py-4 transition-colors duration-[140ms] ease-out hover:bg-oatmeal"
              >
                <span className="flex size-10 items-center justify-center border border-brown text-brown">
                  <FacebookMark size={19} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-semibold text-brown">
                    Message on Facebook
                  </span>
                  <span className="block truncate text-[12.5px] text-muted">
                    {seller.facebook?.replace(/^https:\/\/(www\.)?facebook\.com\//, "facebook.com/")}
                  </span>
                </span>
                <ArrowRightIcon size={17} className="ml-auto text-muted" />
              </a>
            </li>
          )}
        </ul>
      ) : (
        <div className="border-t border-rule pt-4">
          <p className="t-body-sm text-brown-2">
            {seller.name} has not added a WhatsApp number or a Facebook page yet, so there is no
            link to open. The listing itself is still live.
          </p>
          <button
            type="button"
            onClick={() => void messageOnAzbakeya()}
            disabled={starting}
            className={cx(pillBase, pillSize.md, pill.outline, "mt-3 w-full")}
          >
            {starting ? "Opening a thread…" : "Message on Azbakeya instead"}
          </button>
          {chatError && (
            <p role="alert" className="mt-2 text-[12.5px] text-accent">
              {chatError}
            </p>
          )}
          <p className="t-meta mt-3 text-muted">
            Sellers set their contact details on their profile. If this is your listing, add them
            on My profile so buyers can reach you.
          </p>
        </div>
      )}

      <p className="mt-4 bg-oatmeal px-4 py-3 text-[12.5px] leading-relaxed text-muted">
        The seller set this price. It is shown here exactly as they entered it and Azbakeya never
        changes it.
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

    // The id and the timestamp are the same instant, made once here in the click handler, so a
    // proposal can never be stored with an id that does not match the time it was sent at.
    const createdAt = new Date().toISOString();
    add({
      id: `ex-local-${createdAt}`,
      direction: "outgoing",
      wantedListingId: book.id,
      offeredTitle: offered.title,
      offeredAuthor: offered.author,
      cashDifferenceEgp: difference ? Number(difference) : null,
      message: message.trim() || "No message added.",
      status: "Pending",
      createdAt,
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

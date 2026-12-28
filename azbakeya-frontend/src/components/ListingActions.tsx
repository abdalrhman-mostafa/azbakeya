"use client";

import { ApiError, apiGet, apiMutate } from "@/lib/api";
import { track } from "@/lib/analytics";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FavoriteButton } from "@/components/FavoriteButton";
import { Modal } from "@/components/Modal";
import { FacebookMark, InstagramMark, WhatsAppMark } from "@/components/brand-icons";
import { ArrowForwardIcon, CheckIcon, FlagIcon, MessageIcon, SwapIcon } from "@/components/icons";
import { useSession } from "@/components/session";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import type { BookListing, Seller } from "@/data/types";
import type { ApiListing } from "@/lib/live";
import { contactMessage, facebookHref, instagramHref, whatsAppHref } from "@/lib/contact";
import { cx, field, label, pill, pillBase, pillSize } from "@/lib/ui";
import { hrefFor } from "@/lib/i18n/locales";
import { listingTitle } from "@/lib/listing-title";

export function ListingActions({
  book,
  seller,
}: {
  book: BookListing;
  seller: Seller;
}) {
  const { user } = useSession();
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const [contactOpen, setContactOpen] = useState(false);
  const [exchangeOpen, setExchangeOpen] = useState(false);

  // A seller cannot propose an exchange on their own book, so the button is not offered there.
  const ownListing = user !== null && user.id === book.sellerId;

  return (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={() => setContactOpen(true)}
        className={cx(pillBase, pillSize.lg, pill.accent, "w-full")}
      >
        {tr("listing.contactSeller")}
        <ArrowForwardIcon size={17} />
      </button>

      {book.listingType !== "For Sale" && !ownListing && (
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
          {tr("listing.proposeExchange")}
        </button>
      )}

      <FavoriteButton
        listingId={book.id}
        title={listingTitle(book.title, locale)}
        variant="pill"
        className="w-full"
      />

      <ContactDialog
        open={contactOpen}
        onClose={() => setContactOpen(false)}
        book={book}
        seller={seller}
        ownListing={ownListing}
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

/**
 * The ways a buyer reaches a seller: the site's own thread, plus whatever external channels the
 * seller has set. The thread is offered on every listing that is not your own, because a WhatsApp
 * number or a Facebook page is a convenience and never the price of reaching the seller.
 *
 * The API enforces the rules (the listing exists, it is not yours); this dialog only decides what
 * to show. A buyer who is not signed in gets the sign-in link and comes back to this listing.
 */
function ContactDialog({
  open,
  onClose,
  book,
  seller,
  ownListing,
}: {
  open: boolean;
  onClose: () => void;
  book: BookListing;
  seller: Seller;
  ownListing: boolean;
}) {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const { user, hydrated } = useSession();
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const message = contactMessage(seller.name, book.title, book.priceAsEntered || null, locale);
  // The number is not in the page. A signed-in visitor asks for it, and the endpoint refuses
  // anyone without a session.
  const [fetchedContact, setFetchedContact] = useState<{
    sellerId: string;
    contact: { whatsappNumber: string | null; facebookUrl: string | null; instagramHandle: string | null };
  } | null>(null);
  useEffect(() => {
    if (!open || !hydrated || !user) return;
    let live = true;
    // Per listing, not per account: a seller who gives one number for a book in Cairo and another
    // for one in Alexandria must not have the second overwrite the first for buyers.
    apiGet<{
      whatsappNumber: string | null;
      facebookUrl: string | null;
      instagramHandle: string | null;
    }>(`/api/contact/listings/${book.id}`)
      .then((value) => {
        if (live && value) setFetchedContact({ sellerId: book.sellerId, contact: value });
      });
    return () => {
      live = false;
    };
  }, [open, hydrated, user, book.sellerId]);

  // Derived, so a closed sheet or a signed-out visitor holds no contact at all.
  const contact =
    open && hydrated && user && fetchedContact?.sellerId === book.sellerId
      ? fetchedContact.contact
      : null;

  const waHref = contact ? whatsAppHref(contact.whatsappNumber, message) : null;
  const fbHref = contact ? facebookHref(contact.facebookUrl) : null;
  const igHref = contact ? instagramHref(contact.instagramHandle) : null;
  const hasExternal = Boolean(waHref || fbHref || igHref);

  async function messageOnAzbakeya() {
    setStarting(true);
    setChatError(null);
    try {
      const started = await apiMutate<{ conversationId: string }>(
        "/api/chat/conversations",
        "POST",
        { listingId: book.id },
      );
      const conversationId = started?.conversationId;
      if (!conversationId) throw new Error("The API did not return a conversation.");

      const query = new URLSearchParams({ c: conversationId, compose: "1" });
      onClose();
      router.push(hrefFor(locale, `/messages?${query}`));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        router.push(hrefFor(locale, `/login?next=${hrefFor(locale, `/books/${book.id}`)}`));
        return;
      }
      setChatError(
        cause instanceof ApiError
          ? cause.message
          : tr("listing.messageError"),
      );
    } finally {
      setStarting(false);
    }
  }

  // Signed out: the panel is a gate, not a list of half-visible channels. One line says why the
  // account is needed, and the way in carries this listing, so the reader lands back on the book
  // they were reading instead of the home page.
  if (hydrated && !user && !ownListing) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={tr("listing.contactTitle").replace("{seller}", seller.name)}
      >
        <p className="t-body-sm text-brown-2">{tr("listing.signInWhy")}</p>
        <Link
          href={hrefFor(locale, `/login?next=${hrefFor(locale, `/books/${book.id}`)}`)}
          className={cx(pillBase, pillSize.lg, pill.accent, "mt-4 w-full")}
        >
          {tr("auth.signInButton")}
          <ArrowForwardIcon size={17} />
        </Link>
        <button
          type="button"
          onClick={onClose}
          className="mt-2 h-11 w-full text-[10px] font-medium tracking-[0.2em] uppercase text-brown-2 transition-colors duration-[140ms] hover:text-brown"
        >
          {tr("listing.notNow")}
        </button>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr("listing.contactTitle").replace("{seller}", seller.name)}
      description={tr("listing.messageNote")}
    >
      {!hasExternal && !ownListing && (
        <p className="t-body-sm mb-3 text-brown-2">
          {hydrated && !user
            ? tr("listing.signInToReach").replace("{seller}", seller.name)
            : tr("listing.noContact").replace("{seller}", seller.name)}
        </p>
      )}

      <ul className="space-y-2.5">
        {waHref && (
          <li>
            <a
              href={waHref}
              onClick={() => track("contact_seller_click", { channel: "whatsapp", listing_id: book.id })}
              target="_blank"
              rel="noreferrer noopener"
              className="flex min-h-11 items-center gap-3 bg-cream px-4 py-4 transition-colors duration-[140ms] ease-out hover:bg-oatmeal"
            >
              <span className="flex size-10 items-center justify-center bg-accent text-cream-2">
                <WhatsAppMark size={19} />
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold text-brown">
                  {tr("listing.whatsappRow")}
                </span>
                <span className="block truncate text-[12.5px] text-muted tabular-nums">
                  {contact?.whatsappNumber}
                </span>
              </span>
              <ArrowForwardIcon size={17} className="ml-auto text-muted" />
            </a>
          </li>
        )}

        {!ownListing && (
          <li>
            {!hydrated ? (
              <p className="t-body-sm px-4 py-4 text-taupe">{tr("listing.checking")}</p>
            ) : user ? (
              <button
                type="button"
                onClick={() => {
                  track("contact_seller_click", { channel: "azbakeya", listing_id: book.id });
                  void messageOnAzbakeya();
                }}
                disabled={starting}
                className="flex min-h-11 w-full items-center gap-3 bg-cream px-4 py-4 text-left transition-colors duration-[140ms] ease-out hover:bg-oatmeal disabled:opacity-60"
              >
                <span className="flex size-10 items-center justify-center bg-brown text-cream-2">
                  <MessageIcon size={19} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-semibold text-brown">
                    {starting ? tr("listing.opening") : tr("listing.message")}
                  </span>
                  <span className="block truncate text-[12.5px] text-muted">{listingTitle(book.title, locale)}</span>
                </span>
                <ArrowForwardIcon size={17} className="ml-auto text-muted" />
              </button>
            ) : (
              <Link
                href={hrefFor(locale, `/login?next=${hrefFor(locale, `/books/${book.id}`)}`)}
                className="flex min-h-11 items-center gap-3 bg-cream px-4 py-4 transition-colors duration-[140ms] ease-out hover:bg-oatmeal"
              >
                <span className="flex size-10 items-center justify-center bg-brown text-cream-2">
                  <MessageIcon size={19} />
                </span>
                <span className="min-w-0">
                  <span className="block text-[14px] font-semibold text-brown">
                    {tr("listing.signInToMessage")}
                  </span>
                  <span className="block truncate text-[12.5px] text-muted">
                    {tr("listing.signInReturn")}
                  </span>
                </span>
                <ArrowForwardIcon size={17} className="ml-auto text-muted" />
              </Link>
            )}
          </li>
        )}

        {fbHref && (
          <li>
            <a
              href={fbHref}
              onClick={() => track("contact_seller_click", { channel: "facebook", listing_id: book.id })}
              target="_blank"
              rel="noreferrer noopener"
              className="flex items-center gap-3 bg-cream px-4 py-4 transition-colors duration-[140ms] ease-out hover:bg-oatmeal"
            >
              <span className="flex size-10 items-center justify-center border border-brown text-brown">
                <FacebookMark size={19} />
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold text-brown">
                  {tr("listing.facebookRow")}
                </span>
                <span className="block truncate text-[12.5px] text-muted">
                  {seller.facebook?.replace(/^https:\/\/(www\.)?facebook\.com\//, "facebook.com/")}
                </span>
              </span>
              <ArrowForwardIcon size={17} className="ml-auto text-muted" />
            </a>
          </li>
        )}
        {igHref && (
          <li>
            <a
              href={igHref}
              onClick={() => track("contact_seller_click", { channel: "instagram", listing_id: book.id })}
              target="_blank"
              rel="noreferrer noopener"
              className="flex items-center gap-3 bg-cream px-4 py-4 transition-colors duration-[140ms] ease-out hover:bg-oatmeal"
            >
              <span className="flex size-10 items-center justify-center border border-brown text-brown">
                <InstagramMark size={19} />
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold text-brown">
                  {tr("listing.instagramRow")}
                </span>
                <span className="block truncate text-[12.5px] text-muted">
                  {igHref.replace(/^https:\/\/www\.instagram\.com\//, "instagram.com/")}
                </span>
              </span>
              <ArrowForwardIcon size={17} className="ml-auto text-muted" />
            </a>
          </li>
        )}
      </ul>

      {chatError && (
        <p role="alert" className="mt-2 text-[12.5px] text-accent">
          {chatError}
        </p>
      )}

      {ownListing && (
        <p className="t-body-sm border-t border-rule pt-4 text-brown-2">
          {tr("listing.ownListing")}
        </p>
      )}

      <p className="mt-4 bg-oatmeal px-4 py-3 text-[12.5px] leading-relaxed text-muted">
        {locale === "ar"
          ? tr("book.priceNote")
          : "The seller set this price. It is shown here exactly as they entered it and Azbakeya never changes it."}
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
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const { user, hydrated } = useSession();
  const [mine, setMine] = useState<ApiListing[] | null>(null);
  const [offeredId, setOfferedId] = useState("");
  const [difference, setDifference] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  // The books a proposal can offer are the signed-in user's own active listings, read from the
  // API when the dialog opens. Nothing is offered from a sample shelf.
  useEffect(() => {
    if (!open || !user) return;
    let cancelled = false;
    apiGet<{ items: ApiListing[] }>("/api/listings/mine?pageSize=60").then((body) => {
      if (cancelled) return;
      setError(null);
      const active = (body?.items ?? []).filter(
        (item) => item.status === "ACTIVE" && item.quantity > 0,
      );
      setMine(active);
      setOfferedId(active[0]?.id ?? "");
    });
    return () => {
      cancelled = true;
    };
  }, [open, user]);

  async function send() {
    const offered = mine?.find((item) => item.id === offeredId);
    if (!offered) {
      setError(tr("listing.chooseBook"));
      return;
    }

    const cash = difference.trim() ? Number(difference) : 0;
    if (!Number.isFinite(cash) || cash < 0) {
      setError(tr("listing.diffNumber"));
      return;
    }

    setSending(true);
    setError(null);
    try {
      const created = await apiMutate<{
        proposal: { id: string; conversationId: string };
      }>("/api/exchange/proposals", "POST", {
        targetListingId: book.id,
        offeredListingIds: [offered.id],
        cashDifferenceEgp: cash,
      });

      // A proposal carries no message of its own, so the note goes into the conversation the
      // proposal opens. A note that fails does not undo the proposal.
      const note = message.trim();
      if (note && created?.proposal?.conversationId) {
        await apiMutate(
          `/api/chat/conversations/${created.proposal.conversationId}/messages`,
          "POST",
          { body: note },
        ).catch(() => undefined);
      }

      setSent(true);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : tr("listing.exchangeError"),
      );
    } finally {
      setSending(false);
    }
  }

  if (!hydrated) {
    return (
      <Modal open={open} onClose={onClose} title={`Propose an exchange with ${seller.name}`}>
        <p className="t-body-sm text-taupe">{tr("listing.checking")}</p>
      </Modal>
    );
  }

  if (!user) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={`Propose an exchange with ${seller.name}`}
        description={`You are offering a book for ${book.title}. Both sides arrange the swap directly.`}
      >
        <p className="t-body-sm text-brown-2">
          Sign in to propose an exchange. Your own listings are what you can offer, so the
          proposal needs your account.
        </p>
        <Link
          href={hrefFor(locale, `/login?next=${hrefFor(locale, `/books/${book.id}`)}`)}
          className={cx(pillBase, pillSize.lg, pill.accent, "mt-4 w-full")}
        >
          Sign in
        </Link>
      </Modal>
    );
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
            href={hrefFor(locale, "/exchanges")}
            className={cx(pillBase, pillSize.md, pill.oatmeal, "mt-5")}
          >
            View my exchanges
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {error && (
            <p role="alert" className="border border-coral/40 bg-coral/8 px-3 py-2 text-[12.5px] font-medium text-coral">
              {error}
            </p>
          )}

          {mine === null ? (
            <p className="t-body-sm text-taupe">{tr("listing.loadingListings")}</p>
          ) : mine.length === 0 ? (
            <div>
              <p className="t-body-sm text-brown-2">
                You have no active listing to offer yet. Publish a book first, then propose the
                swap from this page.
              </p>
              <Link
                href={hrefFor(locale, "/sell")}
                className={cx(pillBase, pillSize.md, pill.outline, "mt-3 w-full")}
              >
                List a book
              </Link>
            </div>
          ) : (
            <>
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
                  {mine.map((listing) => (
                    <option key={listing.id} value={listing.id}>
                      {listingTitle(listing.title, locale)}
                      {listing.priceEgp === null ? "" : ` · ${listing.priceEgp} EGP`}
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
                  Message (optional)
                </label>
                <textarea
                  id="exchange-message"
                  rows={3}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  placeholder={tr("listing.exchangeNote")}
                  className={field}
                />
              </div>

              <button
                type="button"
                onClick={() => void send()}
                disabled={sending}
                className={cx(pillBase, pillSize.lg, pill.accent, "w-full")}
              >
                {sending ? tr("listing.sending") : tr("listing.exchangeSend")}
              </button>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

export function ReportListingLink({ book }: { book: BookListing }) {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<StringId>("listing.reason.wrongPrice");
  const [detail, setDetail] = useState("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  // The API takes a fixed set of reasons; the labels stay as the UI writes them.
  // The API takes a fixed set of codes; the labels are the dictionary's, in either language.
  const REASONS: Partial<Record<StringId, string>> = {
    "listing.reason.wrongPrice": "FAKE_PRICE",
    "listing.reason.counterfeit": "PIRATED_COPY",
    "listing.reason.duplicate": "SPAM",
    "listing.reason.sold": "ALREADY_SOLD",
    "listing.reason.prohibited": "INAPPROPRIATE",
    "listing.reason.other": "INAPPROPRIATE",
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
      setFailure(cause instanceof Error ? cause.message : tr("listing.reportError"));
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
        {tr("listing.report")}
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={tr("listing.report")}
        description={tr("listing.reportNote")}
        size="sm"
      >
        {sent ? (
          <div className="text-center">
            <span className="mx-auto flex size-12 items-center justify-center rounded-none bg-sage/15 text-sage-ink">
              <CheckIcon size={22} />
            </span>
            <p className="mt-3 text-[14.5px] font-semibold text-charcoal">
              {tr("listing.reportFiled")}
            </p>
            <p className="mt-1.5 text-[13px] text-taupe">
              {tr("listing.reportQueued").replace("{title}", listingTitle(book.title, locale))}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label htmlFor="report-reason" className={label}>
                {tr("listing.reasonLabel")}
              </label>
              <select
                id="report-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value as StringId)}
                className={field}
              >
                {[
                  "listing.reason.wrongPrice",
                  "listing.reason.counterfeit",
                  "listing.reason.duplicate",
                  "listing.reason.sold",
                  "listing.reason.prohibited",
                  "listing.reason.other",
                ].map((option) => (
                  <option key={option} value={option}>
                    {tr(option as StringId)}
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
                placeholder={tr("listing.reportPlaceholder")}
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

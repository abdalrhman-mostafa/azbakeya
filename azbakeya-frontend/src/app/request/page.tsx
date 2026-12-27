"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { apiGet, apiMutate } from "@/lib/api";
import { useSession } from "@/components/session";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { hrefFor } from "@/lib/i18n/locales";
import {
  clearRequest,
  emptySnapshot,
  removeFromRequest,
  requestSnapshot,
  subscribeToRequest,
  type RequestedBook,
} from "@/lib/request-list";
import { cx, pageTitle, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";

/**
 * One request, gathered in the browser and sent as a message.
 *
 * Three things this page owes the reader: nothing they collected is lost, so the sign-in link comes
 * back here; a book that is no longer for sale is shown and named rather than quietly dropped; and
 * one send becomes one thread per shop, which the page says before it happens.
 */
type Availability = "checking" | "available" | "gone";

interface SentAnswer {
  threads: { sellerId: string; conversationId: string; books: number }[];
  skipped: { listingId: string; reason: string }[];
}

export default function RequestPage() {
  const locale = useLocale();
  const router = useRouter();
  const { user, hydrated } = useSession();

  // The list itself lives in the browser store; this page reads it rather than copying it into
  // state, so a book added in another tab shows up here without an effect to keep them in step.
  const books = useSyncExternalStore(subscribeToRequest, requestSnapshot, emptySnapshot);
  const [availability, setAvailability] = useState<Record<string, Availability>>({});
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sent, setSent] = useState<SentAnswer | null>(null);
  // How many requests this reader has already sent. The basket below is what they are about to send;
  // this is what they have sent, and it is absent entirely when nobody is signed in.
  const [sentCount, setSentCount] = useState<number | null>(null);

  const tr = (id: Parameters<typeof t>[1]) => t(locale, id);

  // The shelf, asked for again: a book taken since it was added is the one thing this page must not
  // get wrong.
  useEffect(() => {
    if (books.length === 0) return;
    let live = true;

    Promise.all(
      books.map(async (book) => {
        // The API answers a single listing as { listing: { ... } }, not as the listing itself. Reading
        // the status off the envelope made every book look gone, which is how the first live version
        // told a buyer that books on the shelf were no longer available.
        const answer = await apiGet<{ listing?: { status?: string } }>(`/api/listings/${book.id}`);
        return [book.id, answer?.listing?.status === "ACTIVE" ? "available" : "gone"] as const;
      }),
    ).then((results) => {
      if (!live) return;
      const resolved: Record<string, Availability> = {};
      for (const [id, state] of results) resolved[id] = state;
      setAvailability(resolved);
    });

    return () => {
      live = false;
    };
  }, [books]);

  useEffect(() => {
    if (!hydrated || !user) return;
    let live = true;
    apiGet<{ requests: { messageId: string }[] }>("/api/chat/requests").then((answer) => {
      if (live) setSentCount(answer?.requests?.length ?? 0);
    });
    return () => {
      live = false;
    };
  }, [hydrated, user]);

  const shops = useMemo(() => {
    const grouped = new Map<string, { name: string; books: RequestedBook[] }>();
    for (const book of books) {
      const entry = grouped.get(book.sellerId) ?? { name: book.sellerName, books: [] };
      entry.books.push(book);
      grouped.set(book.sellerId, entry);
    }
    return [...grouped.entries()].map(([sellerId, value]) => ({ sellerId, ...value }));
  }, [books]);

  const sendable = books.filter((book) => availability[book.id] !== "gone");
  const gone = books.filter((book) => availability[book.id] === "gone");

  async function send() {
    if (sending || sendable.length === 0) return;
    setSending(true);
    setFailed(false);
    try {
      const answer = await apiMutate<SentAnswer>("/api/chat/requests", "POST", {
        listingIds: sendable.map((book) => book.id),
        locale,
      });
      if (!answer) throw new Error("no answer");
      clearRequest();
      setSent(answer);
      const first = answer.threads[0]?.conversationId;
      if (first) router.push(hrefFor(locale, `/messages?c=${first}`));
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  }

  if (books.length === 0 && !sent) {
    return (
      <div className="mx-auto max-w-[900px] px-4 py-16 sm:px-6">
        <h1 className={pageTitle}>{tr("request.title")}</h1>
        <p className="mt-4 max-w-prose text-[14px] leading-relaxed text-brown-2">{tr("request.empty")}</p>
        <Link href={hrefFor(locale, "/browse")} className={cx(pillBase, pillSize.md, pill.accent, "mt-6 inline-flex")}>
          {tr("request.browse")}
        </Link>
      </div>
    );
  }

  if (sent) {
    return (
      <div className="mx-auto max-w-[900px] px-4 py-16 sm:px-6">
        <h1 className={pageTitle}>{tr("request.sentTitle")}</h1>
        <p className="mt-4 max-w-prose text-[14px] leading-relaxed text-brown-2">
          {tr("request.sentBody")
            .replace("{shops}", String(sent.threads.length))
            .replace("{books}", String(sent.threads.reduce((sum, thread) => sum + thread.books, 0)))}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href={hrefFor(locale, "/messages")} className={cx(pillBase, pillSize.md, pill.accent)}>
            {tr("request.openMessages")}
          </Link>
          <Link href={hrefFor(locale, "/browse")} className={cx(pillBase, pillSize.md, pill.outline)}>
            {tr("request.browse")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[900px] px-4 py-12 sm:px-6">
      <h1 className={pageTitle}>{tr("request.title")}</h1>
      <p className="mt-3 max-w-prose text-[14px] leading-relaxed text-brown-2">{tr("request.lead")}</p>

      {hydrated && user && sentCount !== null && sentCount > 0 && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border border-rule bg-cream px-4 py-3">
          <span className="text-[13px] text-brown-2">
            {sentCount === 1 ? tr("request.cardOne") : tr("request.card").replace("{n}", String(sentCount))}
          </span>
          <Link
            href={hrefFor(locale, "/requests")}
            className="text-[13px] font-medium text-brown underline decoration-rule underline-offset-4 hover:text-brown-2"
          >
            {tr("request.cardLink")}
          </Link>
        </div>
      )}

      {gone.length > 0 && (
        <p className="mt-5 border border-coral bg-white px-4 py-3 text-[13px] leading-relaxed text-coral">
          {tr("request.goneNote").replace("{n}", String(gone.length))}
        </p>
      )}

      <div className="mt-8 space-y-8">
        {shops.map((shop) => (
          <section key={shop.sellerId}>
            <h2 className={sectionTitle}>{shop.name}</h2>
            <ul className="mt-3 divide-y divide-rule border-y border-rule">
              {shop.books.map((book) => {
                const state = availability[book.id] ?? "checking";
                return (
                  <li key={book.id} className="flex flex-wrap items-center gap-3 py-3">
                    <Link
                      href={hrefFor(locale, `/books/${book.id}`)}
                      className={cx(
                        "min-w-0 flex-1 text-[14px] font-medium text-brown hover:underline",
                        state === "gone" && "line-through opacity-60",
                      )}
                    >
                      {book.title}
                    </Link>
                    {book.priceAsEntered && (
                      <span className="text-[13px] text-brown-2">{book.priceAsEntered}</span>
                    )}
                    {state === "gone" && (
                      <span className="border border-coral px-2 py-0.5 text-[11px] font-semibold text-coral">
                        {tr("request.gone")}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => removeFromRequest(book.id)}
                      className="min-h-9 text-[12px] text-brown-2 underline decoration-rule underline-offset-4 hover:text-brown"
                    >
                      {tr("request.remove")}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <div className="mt-10 border-t border-rule-2 pt-6">
        {hydrated && !user ? (
          <>
            <p className="max-w-prose text-[13.5px] leading-relaxed text-brown-2">{tr("request.signInNote")}</p>
            <Link
              href={hrefFor(locale, `/login?next=${encodeURIComponent("/request")}`)}
              className={cx(pillBase, pillSize.md, pill.accent, "mt-4 inline-flex")}
            >
              {tr("request.signIn")}
            </Link>
          </>
        ) : (
          <>
            <p className="text-[13px] text-brown-2">
              {tr("request.summary")
                .replace("{books}", String(sendable.length))
                .replace("{shops}", String(new Set(sendable.map((book) => book.sellerId)).size))}
            </p>
            <button
              type="button"
              onClick={send}
              disabled={sending || sendable.length === 0}
              className={cx(
                pillBase,
                pillSize.md,
                pill.accent,
                "mt-4 inline-flex",
                (sending || sendable.length === 0) && "opacity-60",
              )}
            >
              {sending ? tr("request.sending") : tr("request.send")}
            </button>
            {failed && <p className="mt-3 text-[13px] text-coral">{tr("request.failed")}</p>}
          </>
        )}
      </div>
    </div>
  );
}

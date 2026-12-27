"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiGet } from "@/lib/api";
import { useSession } from "@/components/session";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { hrefFor } from "@/lib/i18n/locales";
import { cx, pageTitle, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";

/**
 * Every request this buyer has sent, newest first.
 *
 * There is no second store to keep in step: a request is a message in the thread it opened, and this
 * page lists those messages with the books they named and the last thing the shop said back. Every
 * row opens the thread, because that is where the answer lives.
 */
interface SentRequest {
  messageId: string;
  conversationId: string;
  sellerId: string;
  sellerName: string | null;
  sentAt: string;
  books: { id: string; title: string; price: string | null; url: string }[];
  lastMessage: string | null;
  lastMessageAt: string | null;
  lastFromSeller: boolean;
}

export default function SentRequestsPage() {
  const locale = useLocale();
  const { user, hydrated } = useSession();
  const [requests, setRequests] = useState<SentRequest[] | null>(null);

  const tr = (id: Parameters<typeof t>[1]) => t(locale, id);

  useEffect(() => {
    if (!hydrated || !user) return;
    let live = true;
    apiGet<{ requests: SentRequest[] }>("/api/chat/requests").then((answer) => {
      if (live) setRequests(answer?.requests ?? []);
    });
    return () => {
      live = false;
    };
  }, [hydrated, user]);

  const when = (value: string) => {
    const date = new Date(value);
    return date.toLocaleDateString(locale === "ar" ? "ar-EG" : "en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  };

  if (hydrated && !user) {
    return (
      <div className="mx-auto max-w-[900px] px-4 py-16 sm:px-6">
        <h1 className={pageTitle}>{tr("requests.title")}</h1>
        <p className="mt-4 max-w-prose text-[14px] leading-relaxed text-brown-2">{tr("requests.signIn")}</p>
        <Link
          href={hrefFor(locale, `/login?next=${encodeURIComponent("/requests")}`)}
          className={cx(pillBase, pillSize.md, pill.accent, "mt-6 inline-flex")}
        >
          {tr("requests.signInButton")}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[900px] px-4 py-12 sm:px-6">
      <h1 className={pageTitle}>{tr("requests.title")}</h1>
      <p className="mt-3 max-w-prose text-[14px] leading-relaxed text-brown-2">{tr("requests.lead")}</p>

      {requests === null ? (
        <p className="mt-8 text-[13.5px] text-brown-2">{tr("requests.loading")}</p>
      ) : requests.length === 0 ? (
        <div className="mt-8">
          <p className="text-[13.5px] text-brown-2">{tr("requests.empty")}</p>
          <Link href={hrefFor(locale, "/browse")} className={cx(pillBase, pillSize.md, pill.outline, "mt-4 inline-flex")}>
            {tr("request.browse")}
          </Link>
        </div>
      ) : (
        <ul className="mt-8 space-y-4">
          {requests.map((item) => (
            <li key={item.messageId} className="border border-rule bg-white p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className={sectionTitle}>{item.sellerName ?? tr("requests.aShop")}</h2>
                <span className="text-[12px] text-muted">{when(item.sentAt)}</span>
              </div>

              <ul className="mt-3 space-y-1">
                {item.books.map((book) => (
                  <li key={book.id} className="flex flex-wrap items-baseline gap-2 text-[13.5px]">
                    <Link href={hrefFor(locale, `/books/${book.id}`)} className="font-medium text-brown hover:underline">
                      {book.title}
                    </Link>
                    {book.price && <span className="text-[12.5px] text-brown-2">{book.price}</span>}
                  </li>
                ))}
              </ul>

              <p className="mt-3 border-t border-rule pt-3 text-[13px] text-brown-2">
                {item.lastMessage
                  ? `${item.lastFromSeller ? tr("requests.reply") : tr("requests.yourLast")}: ${item.lastMessage.split("\n")[0]}`
                  : tr("requests.noReply")}
              </p>

              <Link
                href={hrefFor(locale, `/messages?c=${item.conversationId}`)}
                className={cx(pillBase, pillSize.sm, pill.oatmeal, "mt-3 inline-flex")}
              >
                {tr("requests.open")}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

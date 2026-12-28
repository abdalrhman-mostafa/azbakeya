"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronLeftIcon, MessageIcon } from "@/components/icons";
import { useNotifications } from "@/components/notifications-store";
import { apiGet, apiMutate } from "@/lib/api";
import type { BookListing } from "@/data/types";
import type { Conversation, Message } from "@/data/types";
import { formatTime, initials, relativeDays } from "@/lib/format";
import { cx, field } from "@/lib/ui";
import { splitMessageLinks } from "@/lib/message-links";
import { RequestCard } from "@/components/RequestCard";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { hrefFor } from "@/lib/i18n/locales";
import { listingTitle } from "@/lib/listing-title";

/**
 * A message, with the addresses in it pressable.
 *
 * The text arrives as pieces rather than as HTML (see `splitMessageLinks`), so nothing a sender types
 * can become markup: every word is a text node, and only an http or https address becomes an anchor.
 * The anchor opens in a new tab and carries `nofollow`, because a message is a stranger's link and
 * not something this site vouches for. The bubble already breaks a long word anywhere, so a pasted
 * address wraps inside it instead of stretching the bubble off the screen.
 */
function MessageText({ body, mine }: { body: string; mine: boolean }) {
  const pieces = splitMessageLinks(body);
  return (
    <>
      {pieces.map((piece, index) =>
        piece.kind === "link" ? (
          <a
            key={index}
            href={piece.value}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className={cx("underline underline-offset-2 break-all", mine ? "text-white" : "text-brown")}
          >
            {piece.value}
          </a>
        ) : (
          <span key={index}>{piece.value}</span>
        ),
      )}
    </>
  );
}

/** Whether this is a screen with room for both panels. 1024 is the breakpoint the grid uses. */
const WIDE = "(min-width: 1024px)";

function subscribeToWide(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function wideSnapshot(): boolean {
  return typeof window !== "undefined" && window.matchMedia(WIDE).matches;
}

/** The server has no window: it renders the desk layout, which is what it did before, and the
 *  phone corrects itself on the first client render. */
function wideOnServer(): boolean {
  return true;
}

export function MessagesClient({
  seed,
  books = [],
  openConversationId,
  initialDraft = "",
  meId = "",
}: {
  seed: Conversation[];
  books?: BookListing[];
  /** The `?c=` thread from a contact link: the conversation to show first. */
  openConversationId?: string;
  initialDraft?: string;
  /** Whose messages these are, so a polled message knows which side of the thread it is on. */
  meId?: string;
}) {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  // Who this person has blocked. Loaded once, because a block is not something that changes while
  // a thread is open except by this person's own hand.
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  const [blockPending, setBlockPending] = useState(false);
  // True from the moment Send is pressed until the server answers: the button is disabled on it and
  // the handler returns on it, so two presses cannot become two messages. The ref is the guard and
  // the state is the label: a state update does not reach a handler that is already running, so two
  // presses in the same tick would both read `false` and both send. A ref is set the moment the first
  // press is handled, which is what makes the second press see it.
  const sendingRef = useRef(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiGet<{ items: { id: string; name: string }[] }>("/api/users/me/blocks")
      .then((body) => {
        if (!cancelled) setBlockedIds((body?.items ?? []).map((item) => item.id));
      })
      .catch(() => {
        // A list that cannot be read leaves the button saying Block, which is the safe default.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const [threads, setThreads] = useState(() =>
    // A thread opened from a contact link is being read right now, so it starts with no unread.
    seed.map((thread) =>
      thread.id === openConversationId ? { ...thread, unread: 0 } : thread,
    ),
  );
  // Which thread is open is a choice, not a default. On a desk the first thread is open from the
  // start because both panels are on screen anyway; on a phone the list comes first and a thread
  // opens when it is tapped, with the panel's own back control to return. Opening one for the reader
  // there is what made the page look like the desk layout on a phone.
  const [chosenId, setChosenId] = useState(
    openConversationId ? seed.find((thread) => thread.id === openConversationId)?.id ?? "" : "",
  );
  const isWide = useSyncExternalStore(subscribeToWide, wideSnapshot, wideOnServer);
  const activeId = chosenId || (isWide ? seed[0]?.id ?? "" : "");
  const markedOpen = useRef(false);
  const listRef = useRef<HTMLUListElement | null>(null);
  // The badge in the nav lives in the notifications store, so reading a thread refreshes it too.
  const { refresh: refreshCounters } = useNotifications();
  const threadsRef = useRef(threads);
  const meIdRef = useRef(meId);
  useEffect(() => {
    threadsRef.current = threads;
  }, [threads]);
  useEffect(() => {
    meIdRef.current = meId;
  }, [meId]);

  const [draft, setDraft] = useState(initialDraft);
  const [error, setError] = useState<string | null>(null);

  const active = threads.find((thread) => thread.id === activeId);

  // Landing on a thread from a link counts as reading it on the server too, the same as tapping
  // it in the list.
  useEffect(() => {
    if (markedOpen.current || !openConversationId) return;
    if (!seed.some((thread) => thread.id === openConversationId)) return;
    markedOpen.current = true;
    void apiMutate(`/api/chat/conversations/${openConversationId}/read`, "POST")
      .then(refreshCounters)
      .catch(() => undefined);
  }, [openConversationId, seed, refreshCounters]);

  // Opening a thread, or receiving a reply, lands on the newest message: on a wide screen the list
  // scrolls itself, and on a phone the page scrolls so the last bubble sits above the composer.
  useEffect(() => {
    const list = listRef.current;
    if (!activeId || !list) return;
    const last = list.lastElementChild as HTMLElement | null;
    if (last) last.scrollIntoView({ block: "end", behavior: "auto" });
  }, [activeId, active?.messages.length]);

  function open(id: string) {
    if (id !== activeId) {
      setDraft("");
      setError(null);
    }
    setChosenId(id);
    void apiMutate(`/api/chat/conversations/${id}/read`, "POST")
      .then(refreshCounters)
      .catch(() => undefined);
    setThreads((current) =>
      current.map((thread) =>
        thread.id === id ? { ...thread, unread: 0 } : thread,
      ),
    );
  }

  // A reply only lands on screen when the page is rendered again, and the page is server-rendered.
  // While a thread is open and the tab is visible, ask for it: ten seconds is quick enough that a
  // reply feels noticed, and it is one small read against a thread the reader is looking at.
  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;

    async function poll() {
      if (document.visibilityState === "hidden") return;

      const body = await apiGet<{
        items: {
          id: string;
          senderId: string;
          body: string | null;
          createdAt: string;
          books?: { id: string; title: string; price: string | null; url: string }[] | null;
        }[];
      }>(`/api/chat/conversations/${activeId}/messages?limit=50`);
      if (cancelled || !body) return;

      const thread = threadsRef.current.find((item) => item.id === activeId);
      const known = new Set((thread?.messages ?? []).map((message) => message.id));
      const fresh = (body.items ?? []).filter((item) => !known.has(item.id));
      if (fresh.length === 0) return;

      const mapped: Message[] = fresh.map((item) => ({
        id: item.id,
        from: item.senderId === meIdRef.current ? "me" : "them",
        body: item.body ?? "",
        at: item.createdAt,
        books: item.books ?? null,
      }));

      setThreads((current) =>
        current.map((item) =>
          item.id === activeId
            ? { ...item, messages: [...item.messages, ...mapped], unread: 0 }
            : item,
        ),
      );

      // The thread is on screen, so anything that arrived in it has been read.
      if (fresh.some((item) => item.senderId !== meIdRef.current)) {
        void apiMutate(`/api/chat/conversations/${activeId}/read`, "POST")
          .then(refreshCounters)
          .catch(() => undefined);
      }
    }

    const timer = window.setInterval(() => void poll(), 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeId, refreshCounters]);

  // Blocking stops messages both ways on the server; this only reflects that in the thread.
  async function toggleBlock() {
    if (!active?.counterpartId || blockPending) return;
    const id = active.counterpartId;
    const wasBlocked = blockedIds.includes(id);

    setBlockPending(true);
    try {
      await apiMutate(`/api/users/${id}/block`, wasBlocked ? "DELETE" : "POST");
      setBlockedIds((current) =>
        wasBlocked ? current.filter((item) => item !== id) : [...current, id],
      );
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tr("msg.blockFailed"));
    } finally {
      setBlockPending(false);
    }
  }

  async function send() {
    const body = draft.trim();
    // The guard, not a delay: a second press while the first is in flight returns here, and so does
    // the form's Enter key if it arrives with a click. `sending` is set before the await, so nothing
    // can slip between the press and the state that disables the button.
    if (!body || !active || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);

    try {
      const saved = await apiMutate<{ id: string; createdAt: string; body: string }>(
        `/api/chat/conversations/${active.id}/messages`,
        "POST",
        { body },
      );
      const message: Message = {
        id: saved.id,
        from: "me",
        body: saved.body ?? body,
        at: saved.createdAt,
      };
      setThreads((current) =>
        current.map((thread) =>
          thread.id === active.id
            ? { ...thread, messages: [...thread.messages, message] }
            : thread,
        ),
      );
      setDraft("");
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tr("msg.sendFailed"));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  return (
    // min-w-0 at every step, and an explicit single column on a phone. A grid column with no
    // template is an auto track, and an auto track is as wide as its content's min-content - which
    // for a nowrap line is the whole line. That is a sideways scroll on a phone, and the rows are
    // truncated already, so nothing needs the room.
    <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[320px_1fr]">
      <div
        className={cx(
          "min-w-0 rounded-none bg-white p-2 border border-rule",
          active ? "hidden lg:block" : "block",
        )}
      >
        {threads.length === 0 && (
          // Nothing has arrived yet. Without this the panel is blank, which reads as a page that
          // failed rather than an inbox with nothing in it.
          <div className="px-3 py-8 text-center">
            <p className="text-[14px] font-semibold text-charcoal">{tr("empty.inboxTitle")}</p>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-taupe">
              {tr("empty.inboxBody")}
            </p>
          </div>
        )}
        <ul>
          {threads.map((thread) => {
            const book = books.find((item) => item.id === thread.listingId);
            const last = thread.messages[thread.messages.length - 1];
            return (
              <li key={thread.id}>
                {/* The name and the initials are the person, so they open the person's page; the line
                    under them is the thread, so it opens the thread. One button wrapping a link is
                    not markup a browser can be trusted with, which is why the row is split here. */}
                <div
                  aria-current={thread.id === activeId ? "true" : undefined}
                  className={cx(
                    "flex w-full items-start gap-3 rounded-none p-3 transition-colors duration-[140ms] ease-out",
                    thread.id === activeId ? "bg-oatmeal" : "hover:bg-ivory",
                  )}
                >
                  {thread.counterpartId ? (
                    <Link
                      href={hrefFor(locale, `/sellers/${thread.counterpartId}`)}
                      aria-label={`${tr("msg.viewProfile")}: ${thread.buyerName}`}
                      className="flex size-9 shrink-0 items-center justify-center rounded-none bg-lavender/15 text-[12px] font-bold text-lavender"
                    >
                      {initials(thread.buyerName, locale)}
                    </Link>
                  ) : (
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-none bg-lavender/15 text-[12px] font-bold text-lavender">
                      {initials(thread.buyerName, locale)}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      {thread.counterpartId ? (
                        <Link
                          href={hrefFor(locale, `/sellers/${thread.counterpartId}`)}
                          className="truncate text-[13.5px] font-semibold text-charcoal hover:underline"
                        >
                          {thread.buyerName}
                        </Link>
                      ) : (
                        <span className="truncate text-[13.5px] font-semibold text-charcoal">
                          {thread.buyerName}
                        </span>
                      )}
                      <span className="shrink-0 text-[11px] text-taupe tabular-nums">
                        {last ? relativeDays(last.at, undefined, locale) : ""}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => open(thread.id)}
                      className="mt-0.5 block w-full truncate text-left text-[12px] text-taupe"
                    >
                      {book ? listingTitle(book.title, locale) : thread.listingId ? tr("msg.listing") : tr("msg.direct")}
                    </button>
                    <span className="mt-0.5 block truncate text-[12px] text-taupe">
                      {last?.body}
                    </span>
                  </span>
                  {thread.unread > 0 && (
                    <span className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-none bg-coral text-[10px] font-bold text-white tabular-nums">
                      {thread.unread}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {active ? (
        <div className="flex min-h-[380px] min-w-0 flex-col rounded-none border border-rule bg-white lg:h-[calc(100dvh-16rem)] lg:min-h-[520px]">
          <div className="flex items-center gap-3 border-b border-sand/60 px-4 py-3">
            <button
              type="button"
              onClick={() => {
                setChosenId("");
                setDraft("");
                setError(null);
              }}
              aria-label={tr("msg.back")}
              className="flex size-9 items-center justify-center rounded-none bg-oatmeal text-charcoal lg:hidden"
            >
              <ChevronLeftIcon size={17} />
            </button>
            <div className="min-w-0">
              {/* The person's name opens their public page: the same place the admin console sends a
                  reader, so there is one destination for "who is this". */}
              {active.counterpartId ? (
                <Link
                  href={hrefFor(locale, `/sellers/${active.counterpartId}`)}
                  className="block truncate text-[14px] font-semibold text-charcoal hover:underline"
                >
                  {active.buyerName}
                </Link>
              ) : (
                <p className="truncate text-[14px] font-semibold text-charcoal">{active.buyerName}</p>
              )}
              {active.listingId ? (
                <Link
                  href={hrefFor(locale, `/books/${active.listingId}`)}
                  className="block truncate text-[12px] text-taupe hover:underline"
                >
                  {books.find((item) => item.id === active.listingId)?.title
                    ? tr("msg.about").replace(
                        "{title}",
                        listingTitle(books.find((item) => item.id === active.listingId)?.title, locale),
                      )
                    : tr("msg.aboutListing")}
                </Link>
              ) : (
                // A direct thread has no book to name, so it says what it is instead of pointing at one.
                <span className="block truncate text-[12px] text-taupe">{tr("msg.direct")}</span>
              )}
            </div>
            {active.counterpartId && (
              <button
                type="button"
                onClick={() => void toggleBlock()}
                disabled={blockPending}
                className={cx(
                  "ml-auto h-9 shrink-0 rounded-none border px-3 text-[12px] font-semibold transition-colors duration-[140ms] ease-out",
                  blockedIds.includes(active.counterpartId)
                    ? "border-rule bg-oatmeal text-charcoal hover:bg-sand"
                    : "border-coral/40 text-coral hover:bg-coral/8",
                  blockPending && "opacity-60",
                )}
              >
                {blockedIds.includes(active.counterpartId) ? tr("msg.unblock") : tr("msg.block")}
              </button>
            )}
          </div>

          <ul
            ref={listRef}
            className={cx(
              // On a phone the thread has its own scroller, so a long conversation can be read
              // without dragging the page. The card stays in normal flow, so when the list reaches
              // its end the page keeps going to the footer. No overscroll-contain on the phone: that
              // traps the gesture inside the pane, which is the thing he could not do.
              "max-h-[min(62vh,520px)] space-y-3 overflow-y-auto px-4 py-4",
              "lg:max-h-none lg:min-h-0 lg:flex-1 lg:overscroll-contain",
            )}
          >
            {error && (
          <p className="mb-2 text-[12px] text-coral">{error}</p>
        )}
        {active.messages.map((message) => (
              <li
                key={message.id}
                className={cx(
                  "flex",
                  message.from === "me" ? "justify-end" : "justify-start",
                )}
              >
                <div className="max-w-[78%] min-w-0">
                  <div
                    className={cx(
                      "rounded-none px-4 py-2.5 text-[13.5px] leading-relaxed break-words [overflow-wrap:anywhere]",
                      message.from === "me"
                        ? "rounded-br-md bg-lavender text-white"
                        : "rounded-bl-md bg-oatmeal text-charcoal",
                    )}
                  >
                    {message.books && message.books.length > 0 ? (
                      <RequestCard books={message.books} mine={message.from === "me"} />
                    ) : (
                      <MessageText body={message.body} mine={message.from === "me"} />
                    )}
                  </div>
                  <p
                    className={cx(
                      "mt-1 text-[11px] text-taupe tabular-nums",
                      message.from === "me" ? "text-right" : "text-left",
                    )}
                  >
                    {formatTime(message.at, locale)}
                  </p>
                </div>
              </li>
            ))}
          </ul>

          {active.counterpartId && blockedIds.includes(active.counterpartId) ? (
            <div className="sticky bottom-0 z-10 border-t border-sand/60 bg-white p-3 lg:static">
              <p className="text-[12.5px] text-taupe">{tr("msg.blockedNote")}</p>
              <button
                type="button"
                onClick={() => void toggleBlock()}
                disabled={blockPending}
                className="mt-2 h-9 rounded-none border border-rule bg-oatmeal px-3 text-[12px] font-semibold text-charcoal hover:bg-sand"
              >
                {tr("msg.unblock")}
              </button>
            </div>
          ) : (
          <form
            className="sticky bottom-0 z-10 flex items-end gap-2 border-t border-sand/60 bg-white p-3 lg:static"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <label htmlFor="message-input" className="sr-only">
              {tr("msg.placeholder")}
            </label>
            <textarea
              id="message-input"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={tr("msg.placeholder")}
              autoComplete="off"
              rows={3}
              className={cx(field, "min-h-11 max-h-40 resize-y py-2.5 [field-sizing:content]")}
            />
            <button
              type="submit"
              disabled={sending}
              className="h-11 shrink-0 rounded-none bg-coral px-5 text-[13.5px] font-semibold text-white transition-[transform,background-color] duration-[140ms] ease-out hover:bg-coral-deep active:scale-[0.97] disabled:pointer-events-none disabled:opacity-60"
            >
              {sending ? tr("msg.sending") : tr("msg.send")}
            </button>
          </form>
          )}
        </div>
      ) : (
        <div className="hidden flex-col items-center justify-center rounded-none bg-white p-10 text-center border border-rule lg:flex">
          <span className="flex size-12 items-center justify-center rounded-none bg-oatmeal text-taupe">
            <MessageIcon size={22} />
          </span>
          <p className="mt-3 text-[14.5px] font-semibold text-charcoal">
            {tr("empty.messagesPick")}
          </p>
          <p className="mt-1.5 max-w-xs text-[13px] text-taupe">
            {tr("empty.messagesBody")}
          </p>
        </div>
      )}
    </div>
  );
}

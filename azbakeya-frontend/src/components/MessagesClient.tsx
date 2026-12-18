"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronLeftIcon, MessageIcon } from "@/components/icons";
import { apiMutate } from "@/lib/api";
import type { BookListing } from "@/data/types";
import type { Conversation, Message } from "@/data/types";
import { formatTime, initials, relativeDays } from "@/lib/format";
import { cx, field } from "@/lib/ui";

export function MessagesClient({
  seed,
  books = [],
  openConversationId,
  initialDraft = "",
}: {
  seed: Conversation[];
  books?: BookListing[];
  /** The `?c=` thread from a contact link: the conversation to show first. */
  openConversationId?: string;
  initialDraft?: string;
}) {
  const [threads, setThreads] = useState(() =>
    // A thread opened from a contact link is being read right now, so it starts with no unread.
    seed.map((thread) =>
      thread.id === openConversationId ? { ...thread, unread: 0 } : thread,
    ),
  );
  const [activeId, setActiveId] = useState(
    openConversationId
      ? seed.find((thread) => thread.id === openConversationId)?.id ?? ""
      : seed[0]?.id ?? "",
  );
  const markedOpen = useRef(false);

  const [draft, setDraft] = useState(initialDraft);
  const [error, setError] = useState<string | null>(null);

  const active = threads.find((thread) => thread.id === activeId);

  // Landing on a thread from a link counts as reading it on the server too, the same as tapping
  // it in the list.
  useEffect(() => {
    if (markedOpen.current || !openConversationId) return;
    if (!seed.some((thread) => thread.id === openConversationId)) return;
    markedOpen.current = true;
    void apiMutate(`/api/chat/conversations/${openConversationId}/read`, "POST").catch(
      () => undefined,
    );
  }, [openConversationId, seed]);

  function open(id: string) {
    if (id !== activeId) {
      setDraft("");
      setError(null);
    }
    setActiveId(id);
    // Reading a thread clears its unread counter on the server too.
    void apiMutate(`/api/chat/conversations/${id}/read`, "POST").catch(() => undefined);
    setThreads((current) =>
      current.map((thread) =>
        thread.id === id ? { ...thread, unread: 0 } : thread,
      ),
    );
  }

  async function send() {
    const body = draft.trim();
    if (!body || !active) return;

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
      setError(cause instanceof Error ? cause.message : "The message did not send.");
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <div
        className={cx(
          "rounded-none bg-white p-2 border border-rule",
          active ? "hidden lg:block" : "block",
        )}
      >
        <ul>
          {threads.map((thread) => {
            const book = books.find((item) => item.id === thread.listingId);
            const last = thread.messages[thread.messages.length - 1];
            return (
              <li key={thread.id}>
                <button
                  type="button"
                  onClick={() => open(thread.id)}
                  aria-current={thread.id === activeId ? "true" : undefined}
                  className={cx(
                    "flex w-full items-start gap-3 rounded-none p-3 text-left transition-colors duration-[140ms] ease-out",
                    thread.id === activeId ? "bg-oatmeal" : "hover:bg-ivory",
                  )}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-none bg-lavender/15 text-[12px] font-bold text-lavender">
                    {initials(thread.buyerName)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13.5px] font-semibold text-charcoal">
                        {thread.buyerName}
                      </span>
                      <span className="shrink-0 text-[11px] text-taupe tabular-nums">
                        {last ? relativeDays(last.at) : ""}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] text-taupe">
                      {book?.title ?? "Listing"}
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] text-taupe">
                      {last?.body}
                    </span>
                  </span>
                  {thread.unread > 0 && (
                    <span className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-none bg-coral text-[10px] font-bold text-white tabular-nums">
                      {thread.unread}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {active ? (
        <div className="flex min-h-[520px] flex-col rounded-none bg-white border border-rule">
          <div className="flex items-center gap-3 border-b border-sand/60 px-4 py-3">
            <button
              type="button"
              onClick={() => {
                setActiveId("");
                setDraft("");
                setError(null);
              }}
              aria-label="Back to conversations"
              className="flex size-9 items-center justify-center rounded-none bg-oatmeal text-charcoal lg:hidden"
            >
              <ChevronLeftIcon size={17} />
            </button>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold text-charcoal">
                {active.buyerName}
              </p>
              <Link
                href={`/books/${active.listingId}`}
                className="truncate text-[12px] text-taupe hover:underline"
              >
                About {books.find((item) => item.id === active.listingId)?.title ?? "this listing"}
              </Link>
            </div>
          </div>

          <ul className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4">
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
                <div className="max-w-[78%]">
                  <div
                    className={cx(
                      "rounded-none px-4 py-2.5 text-[13.5px] leading-relaxed",
                      message.from === "me"
                        ? "rounded-br-md bg-lavender text-white"
                        : "rounded-bl-md bg-oatmeal text-charcoal",
                    )}
                  >
                    {message.body}
                  </div>
                  <p
                    className={cx(
                      "mt-1 text-[11px] text-taupe tabular-nums",
                      message.from === "me" ? "text-right" : "text-left",
                    )}
                  >
                    {formatTime(message.at)}
                  </p>
                </div>
              </li>
            ))}
          </ul>

          <form
            className="flex items-end gap-2 border-t border-sand/60 p-3"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <label htmlFor="message-input" className="sr-only">
              Write a message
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
              placeholder="Write a message"
              autoComplete="off"
              rows={3}
              className={cx(field, "min-h-11 max-h-40 resize-y py-2.5 [field-sizing:content]")}
            />
            <button
              type="submit"
              className="h-11 shrink-0 rounded-none bg-coral px-5 text-[13.5px] font-semibold text-white transition-[transform,background-color] duration-[140ms] ease-out hover:bg-coral-deep active:scale-[0.97]"
            >
              Send
            </button>
          </form>
        </div>
      ) : (
        <div className="hidden flex-col items-center justify-center rounded-none bg-white p-10 text-center border border-rule lg:flex">
          <span className="flex size-12 items-center justify-center rounded-none bg-oatmeal text-taupe">
            <MessageIcon size={22} />
          </span>
          <p className="mt-3 text-[14.5px] font-semibold text-charcoal">
            Pick a conversation
          </p>
          <p className="mt-1.5 max-w-xs text-[13px] text-taupe">
            Messages from buyers and sellers about your listings land here.
          </p>
        </div>
      )}
    </div>
  );
}

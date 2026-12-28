"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { apiGet, apiMutate } from "@/lib/api";
import { useSession } from "@/components/session";
import type { AppNotification, NotificationKind } from "@/data/types";

export interface UnreadMessages {
  /** Threads with something unread. */
  conversations: number;
  /** Messages waiting, which is the number on the badge. */
  messages: number;
}

/**
 * One row in the bell, which is one person. Several messages from the same reader used to arrive as
 * several rows saying the same thing, so the newest of them is the row and `ids` is every
 * notification behind it: marking the row read clears all of them at the API.
 */
export interface NotificationItem extends AppNotification {
  ids: string[];
  /** The API's own type ("MESSAGE", "WELCOME", …): the site needs it to word the row's action. */
  type: string;
}

interface NotificationsValue {
  items: NotificationItem[];
  unreadCount: number;
  /** False until the first read has answered, so a page never shows "nothing" before it knows. */
  loaded: boolean;
  /** Whether anybody is signed in yet, so a page can tell "no account" from "nothing unread". */
  signedIn: boolean;
  hydrated: boolean;
  messageUnread: UnreadMessages;
  /** The conversation the messages icon opens: the thread that last had a message. */
  lastConversationId: string | null;
  markRead: (id: string) => void;
  markAllRead: () => void;
  /** Re-reads both counters now, for after the reader has done something that changes them. */
  refresh: () => void;
  error: string | null;
}

const NotificationsContext = createContext<NotificationsValue | null>(null);

const KINDS: Record<string, NotificationKind> = {
  MESSAGE: "message",
  EXCHANGE_PROPOSAL: "exchange-received",
  EXCHANGE_ACCEPTED: "exchange-accepted",
  EXCHANGE_COMPLETED: "exchange-accepted",
  EXCHANGE_PROPOSAL_DECLINED: "listing-status",
  // Every reservation notice opens the book it is about, so they all read as one kind.
  RESERVATION_RECEIVED: "reservation",
  RESERVATION_CONFIRMED: "reservation",
  RESERVATION_RELEASED: "reservation",
  RESERVATION_EXPIRED: "reservation",
  RESERVATION_SOLD_ELSEWHERE: "reservation",
  RESERVATION_CANCELLED: "reservation",
  // A new book from a followed shop opens that book; a batch opens the shop it came from.
  NEW_LISTING: "listing-status",
  NEW_LISTINGS: "listing-status",
  WELCOME: "listing-status",
};

const HREFS: Record<string, string> = {
  EXCHANGE_PROPOSAL: "/exchanges",
  EXCHANGE_ACCEPTED: "/exchanges",
  EXCHANGE_COMPLETED: "/exchanges",
};

interface ApiNotification {
  id: string;
  type: string;
  /** "listing" or "bookstore": what the entity id names, which is what decides the link. */
  entityType?: string | null;
  titleEn: string;
  bodyEn: string;
  titleAr?: string | null;
  bodyAr?: string | null;
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
}

interface ApiConversation {
  id: string;
  counterpartId: string;
  counterpartName: string | null;
  unread: number;
  lastMessageAt: string;
}

/**
 * Where a notification should take the reader. A message notification opens the conversation it is
 * about; everything else has a fixed page.
 */
function hrefFor(item: ApiNotification): string {
  if (item.type === "MESSAGE" && item.entityId) return `/messages?c=${item.entityId}`;
  // A reservation notice is about one book, and the panel that answers it is on that book's page.
  if (item.type.startsWith("RESERVATION_") && item.entityId) return `/books/${item.entityId}`;
  // A new book opens the book itself. A batch of them is about the shop, so it opens the shop,
  // where the reader sees every book that arrived.
  if (item.type === "NEW_LISTING" && item.entityId) return `/books/${item.entityId}`;
  if (item.type === "NEW_LISTINGS" && item.entityId) return `/sellers/${item.entityId}`;
  // The welcome points at the guide: that is the whole of what it has to say.
  if (item.type === "WELCOME") return "/guide";
  return HREFS[item.type] ?? "/notifications";
}

function toRow(item: ApiNotification, ids: string[]): NotificationItem {
  return {
    id: item.id,
    kind: KINDS[item.type] ?? "listing-status",
    title: item.titleEn,
    body: item.bodyEn,
    titleAr: item.titleAr ?? null,
    bodyAr: item.bodyAr ?? null,
    at: item.createdAt,
    unread: item.readAt === null,
    href: hrefFor(item),
    ids,
    type: item.type,
  };
}

/**
 * One row per person. The API already keeps one unread MESSAGE notification per conversation, but a
 * person can have several conversations (one per book they asked about), which is what stacked into
 * "three notifications from the same reader". The conversation is the only thing a message
 * notification carries, so the counterpart behind each conversation is what the rows are keyed by.
 * The API answers newest first, so the first row seen for a person is the one worth showing.
 */
function groupByPerson(
  items: ApiNotification[],
  personOf: Map<string, string>,
): NotificationItem[] {
  const rows: NotificationItem[] = [];
  const seen = new Map<string, NotificationItem>();

  for (const item of items) {
    const person =
      item.type === "MESSAGE" && item.entityId
        ? personOf.get(item.entityId) ?? `conversation:${item.entityId}`
        : null;

    if (person === null) {
      rows.push(toRow(item, [item.id]));
      continue;
    }

    const existing = seen.get(person);
    if (existing) {
      existing.ids.push(item.id);
      continue;
    }

    const row = toRow(item, [item.id]);
    seen.set(person, row);
    rows.push(row);
  }

  return rows;
}

/**
 * How often the counters and the conversations are re-read. The site is a set of server-rendered
 * pages, so nothing pushes; this is the whole of the "live" story. Thirty seconds is short enough
 * that a reply feels noticed and long enough that a tab left open costs almost nothing. The
 * conversation list rides along because it is what turns a notification into a person, and it is
 * also where the messages icon learns which thread to open.
 */
const POLL_MS = 30_000;

const NO_UNREAD: UnreadMessages = { conversations: 0, messages: 0 };

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [messageUnread, setMessageUnread] = useState<UnreadMessages>(NO_UNREAD);
  const [lastConversationId, setLastConversationId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const { user, hydrated } = useSession();

  // The list a click reads from. A state updater runs after the handler returns, so the ids behind a
  // row have to be looked up before the update rather than inside it.
  const itemsRef = useRef<NotificationItem[]>([]);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // Both counters come from one place and one timer, so the bell and the messages badge can never
  // disagree about how much is waiting.
  const load = useCallback(async () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;

    // Unread only: reading a notification is what clears it, so a read row must not come back on
    // the next poll.
    const [notifications, unread, conversations] = await Promise.all([
      apiGet<{ items: ApiNotification[] }>("/api/notifications?unreadOnly=true&pageSize=50"),
      apiGet<{ conversations: number; messages: number }>("/api/chat/unread"),
      apiGet<{ items: ApiConversation[] }>("/api/chat/conversations"),
    ]);

    const threads = conversations?.items ?? [];
    // The API answers most recently active first, which is the thread the messages icon should open.
    setLastConversationId(threads[0]?.id ?? null);

    if (notifications) {
      const personOf = new Map(threads.map((thread) => [thread.id, thread.counterpartId]));
      setItems(groupByPerson(notifications.items ?? [], personOf));
    }
    if (unread) setMessageUnread({ conversations: unread.conversations, messages: unread.messages });
    setLoaded(true);
  }, []);

  // Notifications belong to an account, so a visitor with no session is not asked for them: the
  // answer would only be a 401 in the console.
  useEffect(() => {
    // Signed out is not an error state: the values are hidden at render (see the memo below), and
    // there is nothing to ask the API for.
    if (!hydrated || !user) return;

    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      void load();
    };

    tick();
    const timer = window.setInterval(tick, POLL_MS);
    // Coming back to the tab is the moment the reader most wants the truth, so do not wait out the
    // rest of the interval.
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [user, hydrated, load]);

  // A read notification is a cleared one: the row leaves the list here and at the API, and the
  // unread-only read above keeps it from returning on the next poll.
  const markRead = useCallback((id: string) => {
    const row = itemsRef.current.find((item) => item.id === id);
    if (!row) return;

    setItems((current) => current.filter((item) => item.id !== id));
    for (const notificationId of row.ids) {
      apiMutate(`/api/notifications/${notificationId}/read`, "POST").catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "Could not mark that as read.");
      });
    }
  }, []);

  const markAllRead = useCallback(() => {
    setItems(() => []);
    apiMutate("/api/notifications/read-all", "POST").catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "Could not mark everything as read.");
    });
  }, []);

  // A visitor with no session has no notifications, whatever the last account left behind.
  const signedIn = user !== null;
  const shown = signedIn ? items : [];
  const value = useMemo<NotificationsValue>(
    () => ({
      items: shown,
      loaded: signedIn && loaded,
      signedIn,
      hydrated,
      unreadCount: shown.length,
      messageUnread: signedIn ? messageUnread : NO_UNREAD,
      lastConversationId: signedIn ? lastConversationId : null,
      markRead,
      markAllRead,
      refresh: () => void load(),
      error,
    }),
    [
      shown,
      signedIn,
      hydrated,
      loaded,
      messageUnread,
      lastConversationId,
      markRead,
      markAllRead,
      load,
      error,
    ],
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsValue {
  const value = useContext(NotificationsContext);
  if (!value) throw new Error("useNotifications must be used inside NotificationsProvider");
  return value;
}

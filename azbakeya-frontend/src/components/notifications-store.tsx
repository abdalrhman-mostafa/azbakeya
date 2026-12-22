"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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

interface NotificationsValue {
  items: AppNotification[];
  unreadCount: number;
  /** False until the first read has answered, so a page never shows "nothing" before it knows. */
  loaded: boolean;
  /** Whether anybody is signed in yet, so a page can tell "no account" from "nothing unread". */
  signedIn: boolean;
  hydrated: boolean;
  messageUnread: UnreadMessages;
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
};

const HREFS: Record<string, string> = {
  EXCHANGE_PROPOSAL: "/exchanges",
  EXCHANGE_ACCEPTED: "/exchanges",
  EXCHANGE_COMPLETED: "/exchanges",
};

interface ApiNotification {
  id: string;
  type: string;
  titleEn: string;
  bodyEn: string;
  titleAr?: string | null;
  bodyAr?: string | null;
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
}

/**
 * Where a notification should take the reader. A message notification opens the conversation it is
 * about; everything else has a fixed page.
 */
function hrefFor(item: ApiNotification): string {
  if (item.type === "MESSAGE" && item.entityId) return `/messages?c=${item.entityId}`;
  return HREFS[item.type] ?? "/notifications";
}

/**
 * How often the two counters are re-read. The site is a set of server-rendered pages, so nothing
 * pushes; this is the whole of the "live" story. Thirty seconds is short enough that a reply feels
 * noticed and long enough that a tab left open costs almost nothing: two small reads.
 */
const POLL_MS = 30_000;

const NO_UNREAD: UnreadMessages = { conversations: 0, messages: 0 };

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [messageUnread, setMessageUnread] = useState<UnreadMessages>(NO_UNREAD);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const { user, hydrated } = useSession();

  // Both counters come from one place and one timer, so the bell and the messages badge can never
  // disagree about how much is waiting.
  const load = useCallback(async () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;

    const [notifications, unread] = await Promise.all([
      apiGet<{ items: ApiNotification[] }>("/api/notifications?pageSize=50"),
      apiGet<{ conversations: number; messages: number }>("/api/chat/unread"),
    ]);

    if (notifications) {
      setItems(
        (notifications.items ?? []).map((item) => ({
          id: item.id,
          kind: KINDS[item.type] ?? "listing-status",
          title: item.titleEn,
          body: item.bodyEn,
          titleAr: item.titleAr ?? null,
          bodyAr: item.bodyAr ?? null,
          at: item.createdAt,
          unread: item.readAt === null,
          href: hrefFor(item),
        })),
      );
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

  const markRead = useCallback((id: string) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, unread: false } : item)));
    apiMutate(`/api/notifications/${id}/read`, "POST").catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "Could not mark that as read.");
    });
  }, []);

  const markAllRead = useCallback(() => {
    setItems((current) => current.map((item) => ({ ...item, unread: false })));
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
      unreadCount: shown.filter((item) => item.unread).length,
      messageUnread: signedIn ? messageUnread : NO_UNREAD,
      markRead,
      markAllRead,
      refresh: () => void load(),
      error,
    }),
    [shown, signedIn, hydrated, loaded, messageUnread, markRead, markAllRead, load, error],
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsValue {
  const value = useContext(NotificationsContext);
  if (!value) throw new Error("useNotifications must be used inside NotificationsProvider");
  return value;
}

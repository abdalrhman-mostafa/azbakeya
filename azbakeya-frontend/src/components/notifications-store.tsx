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

interface NotificationsValue {
  items: AppNotification[];
  unreadCount: number;
  markRead: (id: string) => void;
  markAllRead: () => void;
  error: string | null;
}

const NotificationsContext = createContext<NotificationsValue | null>(null);

const KINDS: Record<string, NotificationKind> = {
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
  readAt: string | null;
  createdAt: string;
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { user, hydrated } = useSession();

  // Notifications belong to an account, so a visitor with no session is not asked for them: the
  // answer would only be a 401 in the console.
  useEffect(() => {
    if (!hydrated || !user) return;
    let cancelled = false;
    apiGet<{ items: ApiNotification[] }>("/api/notifications?pageSize=50").then((body) => {
      if (cancelled) return;
      setItems(
        (body?.items ?? []).map((item) => ({
          id: item.id,
          kind: KINDS[item.type] ?? "listing-status",
          title: item.titleEn,
          body: item.bodyEn,
          at: item.createdAt,
          unread: item.readAt === null,
          href: HREFS[item.type] ?? "/notifications",
        })),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [user, hydrated]);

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
      unreadCount: shown.filter((item) => item.unread).length,
      markRead,
      markAllRead,
      error,
    }),
    [shown, markRead, markAllRead, error],
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsValue {
  const value = useContext(NotificationsContext);
  if (!value) throw new Error("useNotifications must be used inside NotificationsProvider");
  return value;
}

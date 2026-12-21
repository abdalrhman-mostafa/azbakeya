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

interface FavoritesValue {
  ids: string[];
  isFavorite: (id: string) => boolean;
  toggle: (id: string) => void;
  remove: (id: string) => void;
  count: number;
  error: string | null;
  /** True once the account's favourites have arrived (or it is settled that there is no account). */
  ready: boolean;
}

const FavoritesContext = createContext<FavoritesValue | null>(null);

/**
 * Favourites live on the server. The optimistic update keeps the heart responsive; a failed call
 * rolls it back and surfaces the reason instead of pretending it worked.
 */
export function FavoritesProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const { user, hydrated } = useSession();

  // Favourites belong to an account, so a visitor with no session is not asked for them: the answer
  // would only be a 401 in the console.
  useEffect(() => {
    // A visitor has no favourites to wait for, so the answer is settled as soon as we know that.
    if (hydrated && !user) setReady(true);
    if (!hydrated || !user) return;
    let cancelled = false;
    apiGet<{ items: { id: string }[] }>("/api/favorites?pageSize=60").then((body) => {
      if (cancelled) return;
      setIds((body?.items ?? []).map((item) => item.id));
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [user, hydrated]);

  const add = useCallback(async (id: string) => {
    setIds((current) => (current.includes(id) ? current : [...current, id]));
    try {
      await apiMutate(`/api/favorites/${id}`, "PUT");
      setError(null);
    } catch (cause) {
      setIds((current) => current.filter((item) => item !== id));
      setError(cause instanceof Error ? cause.message : "Could not save that book.");
    }
  }, []);

  const remove = useCallback(async (id: string) => {
    setIds((current) => current.filter((item) => item !== id));
    try {
      await apiMutate(`/api/favorites/${id}`, "DELETE");
      setError(null);
    } catch (cause) {
      setIds((current) => (current.includes(id) ? current : [...current, id]));
      setError(cause instanceof Error ? cause.message : "Could not remove that book.");
    }
  }, []);

  // A visitor with no session has no favourites, whatever the last account left behind.
  const signedIn = user !== null;
  const value = useMemo<FavoritesValue>(
    () => ({
      ids: signedIn ? ids : [],
      count: signedIn ? ids.length : 0,
      error,
      ready,
      isFavorite: (id: string) => signedIn && ids.includes(id),
      toggle: (id: string) => {
        if (ids.includes(id)) void remove(id);
        else void add(id);
      },
      remove: (id: string) => void remove(id),
    }),
    [ids, signedIn, error, ready, add, remove],
  );

  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}

export function useFavorites(): FavoritesValue {
  const value = useContext(FavoritesContext);
  if (!value) throw new Error("useFavorites must be used inside FavoritesProvider");
  return value;
}

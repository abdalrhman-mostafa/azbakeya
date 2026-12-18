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

interface FavoritesValue {
  ids: string[];
  isFavorite: (id: string) => boolean;
  toggle: (id: string) => void;
  remove: (id: string) => void;
  count: number;
  error: string | null;
}

const FavoritesContext = createContext<FavoritesValue | null>(null);

/**
 * Favourites live on the server. The optimistic update keeps the heart responsive; a failed call
 * rolls it back and surfaces the reason instead of pretending it worked.
 */
export function FavoritesProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiGet<{ items: { id: string }[] }>("/api/favorites?pageSize=60").then((body) => {
      if (!cancelled) setIds((body?.items ?? []).map((item) => item.id));
    });
    return () => {
      cancelled = true;
    };
  }, []);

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

  const value = useMemo<FavoritesValue>(
    () => ({
      ids,
      count: ids.length,
      error,
      isFavorite: (id: string) => ids.includes(id),
      toggle: (id: string) => {
        if (ids.includes(id)) void remove(id);
        else void add(id);
      },
      remove: (id: string) => void remove(id),
    }),
    [ids, error, add, remove],
  );

  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}

export function useFavorites(): FavoritesValue {
  const value = useContext(FavoritesContext);
  if (!value) throw new Error("useFavorites must be used inside FavoritesProvider");
  return value;
}

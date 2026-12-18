"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * A tiny localStorage-backed list so actions in this demo build are real:
 * a saved favorite, a sent exchange proposal or a filed report survives a
 * reload and shows up on the page that lists it. Swap for the REST calls in
 * src/data/api.ts when the backend is live.
 */
export function useLocalList<T extends { id: string }>(key: string, seed: T[]) {
  const [items, setItems] = useState<T[]>(seed);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) setItems(parsed as T[]);
    } catch {
      /* keep the seed */
    }
  }, [key]);

  const setAll = useCallback(
    (next: T[]) => {
      setItems(next);
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* ignore */
      }
    },
    [key],
  );

  const add = useCallback(
    (item: T) => {
      setItems((current) => {
        const next = [item, ...current];
        try {
          window.localStorage.setItem(key, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [key],
  );

  const update = useCallback(
    (id: string, patch: Partial<T>) => {
      setItems((current) => {
        const next = current.map((item) =>
          item.id === id ? { ...item, ...patch } : item,
        );
        try {
          window.localStorage.setItem(key, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [key],
  );

  return { items, setAll, add, update };
}

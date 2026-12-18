"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * A tiny localStorage-backed list so actions in this demo build are real:
 * a saved favorite, a sent exchange proposal or a filed report survives a
 * reload and shows up on the page that lists it. Swap for the REST calls in
 * src/data/api.ts when the backend is live.
 *
 * localStorage is the store and React subscribes to it, so the list rehydrates
 * when the component mounts, every component reading the same key sees the same
 * value, and nothing can drift from what was written. There is no effect and no
 * second copy of the state to keep in step.
 */

type Listener = () => void;

const listeners = new Map<string, Set<Listener>>();

/** The parsed value for a key, kept with the raw text it came from. */
const snapshots = new Map<string, { raw: string | null; value: unknown[] }>();

/** The seed a key was first read with, so the server and the client start from the same array. */
const seeds = new Map<string, unknown[]>();

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function subscribe(key: string, listener: Listener): () => void {
  let set = listeners.get(key);
  if (!set) {
    set = new Set<Listener>();
    listeners.set(key, set);
  }
  set.add(listener);

  return () => {
    set.delete(listener);
  };
}

/**
 * The stored list, or the seed when nothing is stored. The same array comes back
 * until localStorage actually changes, which is what useSyncExternalStore needs.
 */
function getSnapshot<T extends { id: string }>(key: string, seed: T[]): T[] {
  const raw = readRaw(key);
  const cached = snapshots.get(key);
  if (cached && cached.raw === raw) return cached.value as T[];

  let value: unknown[] = seed;
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) value = parsed;
    } catch {
      /* keep the seed */
    }
  }

  snapshots.set(key, { raw, value });
  return value as T[];
}

/** On the server there is no localStorage, so the seed is the whole list. */
function getServerSnapshot<T extends { id: string }>(key: string, seed: T[]): T[] {
  const cached = seeds.get(key);
  if (cached) return cached as T[];

  seeds.set(key, seed);
  return seed;
}

function write(key: string, next: unknown[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    /* ignore */
  }

  const set = listeners.get(key);
  if (set) for (const listener of set) listener();
}

export function useLocalList<T extends { id: string }>(key: string, seed: T[]) {
  const items = useSyncExternalStore(
    useCallback((listener: Listener) => subscribe(key, listener), [key]),
    useCallback(() => getSnapshot(key, seed), [key, seed]),
    useCallback(() => getServerSnapshot(key, seed), [key, seed]),
  );

  const setAll = useCallback(
    (next: T[]) => {
      write(key, next);
    },
    [key],
  );

  const add = useCallback(
    (item: T) => {
      write(key, [item, ...getSnapshot(key, seed)]);
    },
    [key, seed],
  );

  const update = useCallback(
    (id: string, patch: Partial<T>) => {
      const next = getSnapshot(key, seed).map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      );
      write(key, next);
    },
    [key, seed],
  );

  return { items, setAll, add, update };
}

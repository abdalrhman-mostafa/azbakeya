"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether the filter panel is open, and which section it should open at.
 *
 * The trigger and the panel are not in the same place any more: the one button sits in the row with
 * the sort control, and the panel is rendered by the filter component. A small store is what lets
 * them be two components in two places without either owning the other.
 */
type FiltersPanelState = {
  open: boolean;
  /** The section the panel scrolls to, when it was opened from somewhere specific. */
  focus: string | null;
};

let state: FiltersPanelState = { open: false, focus: null };
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

function snapshot() {
  return state;
}

export function openFilters(focus: string | null = null) {
  state = { open: true, focus };
  emit();
}

export function closeFilters() {
  if (!state.open) return;
  state = { open: false, focus: null };
  emit();
}

export function useFiltersPanel(): FiltersPanelState {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

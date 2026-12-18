"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The one motion rule, in code.
 *
 * Transform and opacity move; nothing else does. The spring curve is for the heart and the toggles,
 * and nothing moves at all when the reader has asked for reduced motion. These helpers only keep a
 * surface mounted long enough to play its exit, and restart a shake; the motion itself lives in
 * globals.css, retuned to the same tokens every other component uses.
 */

export function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export type PresenceState = "closed" | "open" | "closing";

/**
 * Keeps a surface mounted for the length of its close transition, and paints it once in its start
 * state before it opens, so the transition has somewhere to come from. `state` is what the surface
 * writes to `data-state`: "closed" is the start of the open transition, "closing" is the start of
 * the close.
 *
 * The open/close change is handled while rendering, because it is a change of what to render, not a
 * side effect; only the two timers are effects.
 */
export function usePresence(
  open: boolean,
  closeMs: number,
): { mounted: boolean; state: PresenceState } {
  const [mounted, setMounted] = useState(open);
  const [state, setState] = useState<PresenceState>(open ? "open" : "closed");
  const [wasOpen, setWasOpen] = useState(open);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setMounted(true);
      setState("closed");
    } else if (mounted) {
      setState("closing");
    }
  }

  // two frames: one to paint the start state, one to move away from it
  useEffect(() => {
    if (!open || !mounted || state !== "closed") return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setState("open"));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [open, mounted, state]);

  useEffect(() => {
    if (state !== "closing") return;
    const timer = window.setTimeout(
      () => {
        setState("closed");
        setMounted(false);
      },
      reducedMotion() ? 0 : closeMs,
    );
    return () => window.clearTimeout(timer);
  }, [state, closeMs]);

  return { mounted, state };
}

/**
 * One shake per failed submit, never a loop. The class is dropped first and the layout read back
 * so a second failure inside the same second replays the animation instead of doing nothing.
 */
export function useShake<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T | null>(null);

  const shake = useCallback(() => {
    const node = ref.current;
    if (!node || reducedMotion()) return;
    node.classList.remove("shake");
    void node.offsetWidth;
    node.classList.add("shake");
    window.setTimeout(() => node.classList.remove("shake"), 320);
  }, []);

  return { ref, shake };
}

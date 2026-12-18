"use client";

import { useEffect, useRef, useState } from "react";
import { reducedMotion } from "@/lib/motion";
import { cx } from "@/lib/ui";

/**
 * The text-states swap: the old line leaves upward, the new one arrives from below, 150ms each
 * way, on transform and opacity only. The text never blurs and never changes size, so a caption
 * that swaps as the shelf settles still reads as one caption.
 *
 * Under reduced motion the line simply changes.
 */
export function SwapText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const [shown, setShown] = useState(text);
  const [phase, setPhase] = useState<"in" | "out" | "start">("in");
  const shownRef = useRef(text);

  useEffect(() => {
    if (text === shownRef.current) return;

    const still = reducedMotion();
    let swap = 0;
    let settle = 0;

    const out = requestAnimationFrame(() => {
      if (still) {
        shownRef.current = text;
        setShown(text);
        return;
      }

      setPhase("out");
      swap = window.setTimeout(() => {
        shownRef.current = text;
        setShown(text);
        setPhase("start");
        settle = requestAnimationFrame(() => {
          settle = requestAnimationFrame(() => setPhase("in"));
        });
      }, 150);
    });

    return () => {
      cancelAnimationFrame(out);
      window.clearTimeout(swap);
      cancelAnimationFrame(settle);
    };
  }, [text]);

  return (
    <span
      className={cx("text-swap", className)}
      data-state={phase === "out" ? "out" : phase === "start" ? "in-start" : "in"}
    >
      {shown}
    </span>
  );
}

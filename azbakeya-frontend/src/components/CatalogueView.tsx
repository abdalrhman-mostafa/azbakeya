"use client";

import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { cx } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";

/**
 * Which shape the catalogue is in: ruled rows, or a cover grid. The choice is stored per visitor in
 * this browser only, and one store feeds every control that shows it, so the toggle on the browse
 * count line and the one above the rows can never disagree. The covers keep their view-transition
 * names, so they travel between the two positions instead of cutting.
 */
export type CatalogueView = "list" | "grid";

const STORE_KEY = "azbakeya:catalogue-view";
const STORE_EVENT = "azbakeya:catalogue-view-changed";

function subscribe(onChange: () => void) {
  window.addEventListener(STORE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(STORE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function getSnapshot(): CatalogueView {
  try {
    return window.localStorage.getItem(STORE_KEY) === "grid" ? "grid" : "list";
  } catch {
    return "list";
  }
}

/** The server, and the first client render, always start on the list. */
function getServerSnapshot(): CatalogueView {
  return "list";
}

export function useCatalogueView() {
  const view = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  function choose(next: CatalogueView) {
    if (next === view) return;
    const apply = () => {
      try {
        window.localStorage.setItem(STORE_KEY, next);
      } catch {
        // a browser with storage turned off still gets the toggle for this page
      }
      window.dispatchEvent(new Event(STORE_EVENT));
    };

    const doc = document as Document & { startViewTransition?: (callback: () => void) => void };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof doc.startViewTransition === "function" && !reduced) {
      doc.startViewTransition(() => flushSync(apply));
    } else {
      apply();
    }
  }

  return { view, choose };
}

/**
 * Two sizes of the same control. `md` is the ruled pair above the rows on a desk; `sm` is the
 * compact pair that rides the count line on a phone, where a row of its own would push the first
 * book further down the screen.
 */
export function CatalogueViewToggle({
  size = "md",
  className,
}: {
  size?: "md" | "sm";
  className?: string;
}) {
  const { view, choose } = useCatalogueView();
  const locale = useLocale();
  const words = [
    ["list", t(locale, "view.list")],
    ["grid", t(locale, "view.grid")],
  ] as const;

  if (size === "sm") {
    return (
      <span className={cx("inline-flex h-[26px] shrink-0 border border-rule-2", className)}>
        {words.map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => choose(value)}
            aria-pressed={view === value}
            className={cx(
              "inline-flex items-center px-2 text-[9px] tracking-[0.14em] uppercase transition-colors duration-[140ms]",
              view === value ? "bg-brown text-cream-2" : "text-muted",
            )}
          >
            {label}
          </button>
        ))}
      </span>
    );
  }

  return (
    <div
      className={cx(
        "hidden items-baseline justify-end gap-1 pt-2 pb-4 lg:flex",
        className,
      )}
    >
      {words.map(([value, label]) => (
        <button
          key={value}
          type="button"
          onClick={() => choose(value)}
          aria-pressed={view === value}
          className={cx(
            "inline-flex h-8 items-center border px-3 text-[0.8125rem] tracking-[0.14em] uppercase transition-colors duration-[140ms]",
            view === value
              ? "border-brown text-brown"
              : "border-transparent text-muted hover:text-brown-2",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

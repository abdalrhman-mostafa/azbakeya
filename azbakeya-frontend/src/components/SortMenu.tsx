"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon } from "@/components/icons";
import {
  SORT_FIELDS,
  buildQuery,
  parseSort,
  sortParam,
  sortStateId,
  type BrowseParams,
  type SortChoice,
  type SortDirection,
  type SortKey,
} from "@/lib/browse";
import { t } from "@/lib/i18n/dictionary";
import { browseBase } from "@/lib/i18n/locales";
import { useLocale } from "@/lib/i18n/use-locale";
import { usePresence } from "@/lib/motion";
import { cx } from "@/lib/ui";

/**
 * The order of the catalogue, as a list that opens in this site's own design.
 *
 * A native <select> was here before, and on a phone it opened the operating system's wheel: the same
 * wheel every other site has, different on every device, and nothing to do with the archive this
 * site is built from.
 *
 * Each row carries both directions as two arrows, so a reader chooses the key and the order in one
 * press instead of picking a key and then hunting for a toggle. The arrow in force is filled, and
 * the button spells the whole choice out ("السعر: من الأقل") rather than showing a key alone, so a
 * reader can tell a sorted list from an unsorted one without opening anything.
 */
export function SortMenu({ params }: { params: BrowseParams }) {
  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();
  const choice = parseSort(params.sort);

  const [open, setOpen] = useState(false);
  /**
   * A phone has no room for a panel anchored to a button that can sit anywhere in the row: at 390
   * the list ran off the edge of the screen whenever the button carried its longest label. On a
   * phone the list is pinned edge to edge under the button, measured when it opens; from sm up it
   * is the dropdown anchored to the button.
   */
  const [panelTop, setPanelTop] = useState<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const panel = usePresence(open, 130);

  function toggle() {
    if (!open) {
      if (window.matchMedia("(min-width: 640px)").matches) {
        setPanelTop(null);
      } else {
        const box = triggerRef.current?.getBoundingClientRect();
        setPanelTop(Math.round((box?.bottom ?? 0) + 8));
      }
    }
    setOpen((value) => !value);
  }

  // Escape closes and hands the focus back; a press anywhere else closes too; opening moves the
  // focus onto the order in force, so a keyboard reaches the two arrows with one key.
  useEffect(() => {
    if (!open) return;

    function onPointer(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    }

    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    const frame = requestAnimationFrame(() => {
      const active = wrapRef.current?.querySelector<HTMLButtonElement>(
        "[data-active='true']",
      );
      const first = wrapRef.current?.querySelector<HTMLButtonElement>("[data-order]");
      (active ?? first)?.focus({ preventScroll: true });
    });

    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      cancelAnimationFrame(frame);
    };
  }, [open]);

  function choose(key: SortKey, direction: SortDirection) {
    setOpen(false);
    triggerRef.current?.focus();
    if (key === choice.key && direction === choice.direction) return;

    const next: SortChoice = { key, direction };
    router.push(
      `${browseBase(pathname || "/browse")}${buildQuery(params, {
        sort: sortParam(next),
        page: undefined,
      })}`,
      { scroll: false },
    );
  }

  return (
    <div className="flex items-center gap-2">
      <span className="hidden text-[12.5px] font-medium text-taupe sm:block">
        {t(locale, "sort.label")}
      </span>

      <div ref={wrapRef} className="relative">
        <button
          ref={triggerRef}
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={`${t(locale, "sort.label")}: ${t(locale, sortStateId(choice))}`}
          className="inline-flex h-10 items-center gap-2 rounded-none bg-oatmeal px-3.5 text-[16px] font-semibold text-charcoal transition-colors duration-[140ms] ease-out hover:bg-cream-2 sm:text-[13px]"
        >
          {t(locale, sortStateId(choice))}
          <ChevronDownIcon
            size={14}
            className={cx(
              "shrink-0 text-muted transition-transform duration-[140ms] ease-out",
              open && "rotate-180",
            )}
          />
        </button>

        {panel.mounted && (
          <div
            id={panelId}
            role="group"
            aria-label={t(locale, "sort.panel")}
            data-origin={locale === "ar" ? "top-left" : "top-right"}
            data-state={panel.state}
            style={panelTop !== null ? { top: panelTop } : undefined}
            className={cx(
              "menu-pop fixed inset-x-3 z-[70] border border-rule-2 bg-cream-2",
              "sm:absolute sm:inset-x-auto sm:end-0 sm:top-full sm:mt-2 sm:w-[16rem]",
            )}
          >
            <ul className="py-1.5">
              {SORT_FIELDS.map((field, index) => {
                const inForce = field.key === choice.key;
                return (
                  <li
                    key={field.key}
                    className={cx(
                      "flex items-center justify-between gap-3 px-3 py-1",
                      index > 0 && "border-t border-rule",
                    )}
                  >
                    <span
                      className={cx(
                        "text-[12.5px]",
                        inForce ? "font-semibold text-brown" : "text-brown-2",
                      )}
                    >
                      {t(locale, field.label)}
                    </span>
                    <span className="flex items-center gap-1">
                      {(["asc", "desc"] as const).map((direction) => {
                        const isActive = inForce && choice.direction === direction;
                        const Icon = direction === "asc" ? ArrowUpIcon : ArrowDownIcon;
                        return (
                          <button
                            key={direction}
                            type="button"
                            data-order=""
                            data-active={isActive ? "true" : undefined}
                            onClick={() => choose(field.key, direction)}
                            aria-pressed={isActive}
                            aria-label={t(locale, field.state[direction])}
                            className={cx(
                              "flex size-9 items-center justify-center rounded-none transition-colors duration-[140ms] ease-out",
                              isActive
                                ? "bg-brown text-cream-2"
                                : "text-muted hover:bg-oatmeal hover:text-brown",
                            )}
                          >
                            <Icon size={15} />
                          </button>
                        );
                      })}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

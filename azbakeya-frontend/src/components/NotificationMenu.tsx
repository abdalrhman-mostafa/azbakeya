"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BellIcon, ArrowRightIcon } from "@/components/icons";
import { useNotifications } from "@/components/notifications-store";
import { UnreadBadge } from "@/components/UnreadBadge";
import { formatTime, relativeDays } from "@/lib/format";
import { usePresence } from "@/lib/motion";
import { cx } from "@/lib/ui";
import { hrefFor } from "@/lib/i18n/locales";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";

export function NotificationMenu() {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const { items, unreadCount, markAllRead, markRead } = useNotifications();
  const wrapRef = useRef<HTMLDivElement>(null);
  // the list keeps its own open/close state so it can play its exit
  const menu = usePresence(open, 130);
  // the badge pops for a count that arrives while the reader is here, never on a cold page load
  const [armed, setArmed] = useState(false);
  /**
   * A phone has no room for a 22rem panel anchored to a 44px button: at 390px it hung off the side
   * of the screen, which is why the bell used to send a phone to a page of its own. The panel is the
   * same panel everywhere now, and on a phone it is pinned under the header it belongs to, measured
   * when it opens so the sticky header's own position does not matter.
   */
  const [panelTop, setPanelTop] = useState<number | null>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setArmed(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  /**
   * Measured on the click that opens the panel, not in an effect: the header is already laid out
   * and the click is the only way the panel opens, so nothing has moved by the time it appears.
   */
  function toggle() {
    if (!open) {
      if (window.matchMedia("(min-width: 640px)").matches) {
        setPanelTop(null);
      } else {
        const header = document.querySelector("header");
        const bottom = header?.getBoundingClientRect().bottom ?? 0;
        setPanelTop(Math.round(bottom + 8));
      }
    }
    setOpen((value) => !value);
  }

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t(locale, "notif.aria")}
        className="relative flex size-11 items-center justify-center rounded-none text-brown-2 transition-colors duration-[140ms] ease-out hover:text-brown"
      >
        <BellIcon size={19} />
        {armed && unreadCount > 0 && <UnreadBadge count={unreadCount} />}
      </button>

      {menu.mounted && (
        <div
          role="menu"
          aria-label={t(locale, "notif.aria")}
          data-origin={locale === "ar" ? "top-left" : "top-right"}
          data-state={menu.state}
          style={panelTop !== null ? { top: panelTop } : undefined}
          className={cx(
            "menu-pop z-[70] overflow-hidden border border-rule-2 bg-cream-2",
            // A phone: pinned under the header, edge to edge. Anything wider: the dropdown the
            // desktop already had, anchored to the bell.
            "fixed inset-x-3 top-28 max-h-[70vh]",
            "sm:absolute sm:inset-x-auto sm:end-0 sm:top-full sm:mt-2 sm:max-h-none sm:w-[22rem]",
          )}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule px-4 pt-3.5 pb-2">
            <p className="text-[13px] font-medium text-brown">{t(locale, "notif.title")}</p>
            <button
              type="button"
              onClick={markAllRead}
              className="px-2 py-1 text-[12px] font-medium text-accent transition-colors duration-[140ms] hover:text-oxblood-ink"
            >
              {t(locale, "notif.markAll")}
            </button>
          </div>
          <ul className="max-h-[min(60vh,20rem)] overflow-y-auto overscroll-contain">
            {items.length === 0 && (
              <li className="px-4 py-5 text-[12.5px] leading-relaxed text-muted">
                {t(locale, "notif.empty")}
              </li>
            )}
            {items.slice(0, 5).map((item) => (
              <li key={item.id}>
                <Link
                  href={item.href}
                  onClick={() => {
                    markRead(item.id);
                    setOpen(false);
                  }}
                  className="flex gap-2.5 px-4 py-2.5 transition-colors duration-[140ms] ease-out hover:bg-cream"
                >
                  <span
                    aria-hidden="true"
                    className={cx("mt-1.5 size-1.5 shrink-0", item.unread ? "bg-accent" : "bg-transparent")}
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium text-brown">
                      {locale === "ar" ? item.titleAr || item.title : item.title}
                    </span>
                    <span className="mt-0.5 block line-clamp-2 text-[12px] text-brown-2">
                      {locale === "ar" ? item.bodyAr || item.body : item.body}
                    </span>
                    <span className="mt-1 block text-[11px] text-muted tabular-nums">
                      {relativeDays(item.at, undefined, locale)} · {formatTime(item.at, locale)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Link
            href={hrefFor(locale, "/notifications")}
            onClick={() => setOpen(false)}
            className="block border-t border-rule px-4 py-3 text-center text-[12.5px] font-medium text-brown transition-colors duration-[140ms] hover:bg-cream"
          >
            {t(locale, "notif.seeAll")}
          </Link>
          {/* The guide lives at the foot of the bell's list: it answers "what does this site do",
              which is the question someone opens their notifications with when they are new. */}
          <Link
            href={hrefFor(locale, "/guide")}
            onClick={() => setOpen(false)}
            className="flex items-center justify-between gap-2 border-t border-rule px-4 py-2.5 text-[12px] text-brown-2 transition-colors duration-[140ms] hover:bg-cream hover:text-brown"
          >
            <span>{t(locale, "guide.menu")}</span>
            <ArrowRightIcon size={13} className="rtl:-scale-x-100" />
          </Link>
        </div>
      )}
    </div>
  );
}

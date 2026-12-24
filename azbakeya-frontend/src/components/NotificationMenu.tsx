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
  const { items, unreadCount, markAllRead } = useNotifications();
  const wrapRef = useRef<HTMLDivElement>(null);
  // the list keeps its own open/close state so it can play its exit
  const menu = usePresence(open, 130);
  // the badge pops for a count that arrives while the reader is here, never on a cold page load
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setArmed(true));
    return () => cancelAnimationFrame(frame);
  }, []);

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
    <>
      {/* A phone has no room for a 22rem panel anchored to a 44px button: at 390px it hung 97px off
          the left edge of the screen, so tapping the bell looked like nothing happened. The list it
          would have shown is a page of its own, so on a phone the bell goes there instead. */}
      <Link
        href={hrefFor(locale, "/notifications")}
        aria-label={t(locale, "notif.aria")}
        className="relative flex size-11 items-center justify-center text-charcoal/75 transition-colors duration-[140ms] ease-out hover:bg-oatmeal hover:text-charcoal sm:hidden"
      >
        <BellIcon size={19} />
        {armed && unreadCount > 0 && <UnreadBadge count={unreadCount} />}
      </Link>

      <div ref={wrapRef} className="relative hidden sm:block">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={t(locale, "notif.aria")}
          className="relative flex size-11 items-center justify-center rounded-none text-charcoal/75 transition-colors duration-[140ms] ease-out hover:bg-oatmeal hover:text-charcoal"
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
            className="menu-pop absolute end-0 z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-none bg-white border border-rule-2"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-3.5 pb-2">
              <p className="text-[13px] font-semibold text-charcoal">{t(locale, "notif.title")}</p>
              <button
                type="button"
                onClick={markAllRead}
                className="rounded-none px-2 py-1 text-[12px] font-semibold text-lavender transition-colors duration-[140ms] hover:bg-lavender/10"
              >
                {t(locale, "notif.markAll")}
              </button>
            </div>
            <ul className="max-h-80 overflow-y-auto overscroll-contain">
              {items.length === 0 && (
                <li className="px-4 py-5 text-[12.5px] leading-relaxed text-taupe">
                  {t(locale, "notif.empty")}
                </li>
              )}
              {items.slice(0, 5).map((item) => (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className="flex gap-2.5 px-4 py-2.5 transition-colors duration-[140ms] ease-out hover:bg-ivory"
                  >
                    <span
                      aria-hidden="true"
                      className={cx(
                        "mt-1.5 size-1.5 shrink-0 rounded-none",
                        item.unread ? "bg-lavender" : "bg-transparent",
                      )}
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-charcoal">
                        {locale === "ar" ? item.titleAr || item.title : item.title}
                      </span>
                      <span className="mt-0.5 block line-clamp-2 text-[12px] text-taupe">
                        {locale === "ar" ? item.bodyAr || item.body : item.body}
                      </span>
                      <span className="mt-1 block text-[11px] text-taupe tabular-nums">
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
              className="block border-t border-sand/60 px-4 py-3 text-center text-[12.5px] font-semibold text-charcoal transition-colors duration-[140ms] hover:bg-ivory"
            >
              {t(locale, "notif.seeAll")}
            </Link>
            {/* The guide lives at the foot of the bell's list: it answers "what does this site do",
                which is the question someone opens their notifications with when they are new. */}
            <Link
              href={hrefFor(locale, "/guide")}
              onClick={() => setOpen(false)}
              className="flex items-center justify-between gap-2 border-t border-sand/60 px-4 py-2.5 text-[12px] text-brown-2 transition-colors duration-[140ms] hover:bg-ivory hover:text-brown"
            >
              <span>{t(locale, "guide.menu")}</span>
              <ArrowRightIcon size={13} className="rtl:-scale-x-100" />
            </Link>
          </div>
        )}
      </div>
    </>
  );
}

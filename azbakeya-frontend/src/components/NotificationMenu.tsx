"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BellIcon } from "@/components/icons";
import { useNotifications } from "@/components/notifications-store";
import { formatTime, relativeDays } from "@/lib/format";
import { cx } from "@/lib/ui";

export function NotificationMenu() {
  const [open, setOpen] = useState(false);
  const { items, unreadCount, markAllRead } = useNotifications();
  const wrapRef = useRef<HTMLDivElement>(null);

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
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={
          unreadCount > 0
            ? `Notifications, ${unreadCount} unread`
            : "Notifications"
        }
        className="relative flex size-11 items-center justify-center rounded-none text-charcoal/75 transition-colors duration-[140ms] ease-out hover:bg-oatmeal hover:text-charcoal"
      >
        <BellIcon size={19} />
        {unreadCount > 0 && (
          <span className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-none bg-coral text-[9.5px] font-bold text-white tabular-nums">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Notifications"
          className="absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] origin-top-right overflow-hidden rounded-none bg-white border border-rule-2 [animation:menu-in_160ms_var(--ease-out)]"
        >
          <div className="flex items-center justify-between px-4 pt-3.5 pb-2">
            <p className="text-[13px] font-semibold text-charcoal">Notifications</p>
            <button
              type="button"
              onClick={markAllRead}
              className="rounded-none px-2 py-1 text-[12px] font-semibold text-lavender transition-colors duration-[140ms] hover:bg-lavender/10"
            >
              Mark all read
            </button>
          </div>
          <ul className="max-h-80 overflow-y-auto overscroll-contain">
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
                      {item.title}
                    </span>
                    <span className="mt-0.5 block line-clamp-2 text-[12px] text-taupe">
                      {item.body}
                    </span>
                    <span className="mt-1 block text-[11px] text-taupe tabular-nums">
                      {relativeDays(item.at)} · {formatTime(item.at)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Link
            href="/notifications"
            onClick={() => setOpen(false)}
            className="block border-t border-sand/60 px-4 py-3 text-center text-[12.5px] font-semibold text-charcoal transition-colors duration-[140ms] hover:bg-ivory"
          >
            See all notifications
          </Link>
        </div>
      )}
    </div>
  );
}

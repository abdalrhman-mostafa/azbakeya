"use client";

import Link from "next/link";
import { useNotifications } from "@/components/notifications-store";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";
import { formatTime, relativeDays } from "@/lib/format";

export function NotificationsClient() {
  const { items, unreadCount, loaded, signedIn, hydrated, markRead, markAllRead } = useNotifications();

  // Three states before the list is the answer: not hydrated yet, no account, and the first read
  // still on its way. Only the last one used to be missing, and it read as "Nothing unread".
  if (!hydrated) {
    return <p className="text-[13px] text-taupe">Checking for notifications…</p>;
  }

  if (!signedIn) {
    return (
      <p className="text-[13px] leading-relaxed text-taupe">
        <Link href="/login?next=%2Fnotifications" className="font-semibold text-brown underline">
          Sign in
        </Link>{" "}
        to see your notifications.
      </p>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] text-taupe tabular-nums" aria-live="polite">
          {!loaded
            ? "Checking for notifications…"
            : unreadCount === 0
              ? "Nothing unread"
              : `${unreadCount} unread`}
        </p>
        <button
          type="button"
          onClick={markAllRead}
          disabled={!loaded || unreadCount === 0}
          className={cx(pillBase, pillSize.sm, pill.oatmeal)}
        >
          Mark all as read
        </button>
      </div>

      <ul className="mt-4 space-y-2.5">
        {items.map((item) => (
          <li
            key={item.id}
            className={cx(
              "rounded-none bg-white p-4 border border-rule",
              item.unread ? "" : "opacity-80",
            )}
          >
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className={cx(
                  "mt-1.5 size-2 shrink-0 rounded-none",
                  item.unread ? "bg-lavender" : "bg-sand",
                )}
              />
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold text-charcoal">
                  {item.title}
                </p>
                <p className="mt-1 text-[13px] leading-relaxed break-words text-taupe">
                  {item.body}
                </p>
                <p className="mt-1.5 text-[11.5px] text-taupe tabular-nums">
                  {relativeDays(item.at)} · {formatTime(item.at)}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                <Link
                  href={item.href}
                  onClick={() => markRead(item.id)}
                  className="text-[12.5px] font-semibold text-charcoal hover:underline"
                >
                  Open
                </Link>
                {item.unread && (
                  <button
                    type="button"
                    onClick={() => markRead(item.id)}
                    className="text-[11.5px] text-taupe hover:text-charcoal"
                  >
                    Mark read
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useNotifications } from "@/components/notifications-store";
import { t } from "@/lib/i18n/dictionary";
import { hrefFor } from "@/lib/i18n/locales";
import { useLocale } from "@/lib/i18n/use-locale";
import { count } from "@/lib/i18n/plural";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";
import { formatTime, relativeDays } from "@/lib/format";
import { listingTitle } from "@/lib/listing-title";

const UNREAD = {
  one: "إشعار واحد غير مقروء",
  two: "إشعاران غير مقروءان",
  few: "{n} إشعارات غير مقروءة",
  many: "{n} إشعارًا غير مقروءًا",
};

export function NotificationsClient() {
  const { items, unreadCount, loaded, signedIn, hydrated, markRead, markAllRead } = useNotifications();
  const locale = useLocale();

  // Three states before the list is the answer: not hydrated yet, no account, and the first read
  // still on its way. Only the last one used to be missing, and it read as "Nothing unread".
  if (!hydrated) {
    return <p className="text-[13px] text-taupe">{t(locale, "notifPage.checking")}</p>;
  }

  if (!signedIn) {
    return (
      <p className="text-[13px] leading-relaxed text-taupe">
        <Link
          href={hrefFor(locale, `/login?next=${encodeURIComponent(hrefFor(locale, "/notifications"))}`)}
          className="font-semibold text-brown underline"
        >
          {t(locale, "notifPage.signIn")}
        </Link>{" "}
        {t(locale, "notifPage.signedOut")}
      </p>
    );
  }

  return (
    <div>
      <div className="flex flex-col items-start gap-2">
        <p className="text-[13px] text-taupe tabular-nums" aria-live="polite">
          {!loaded
            ? t(locale, "notifPage.checking")
            : unreadCount === 0
              ? t(locale, "notifPage.nothingUnread")
              : locale === "ar"
                ? count(unreadCount, UNREAD)
                : unreadCount === 1
                  ? "1 unread notification"
                  : `${unreadCount} unread notifications`}
        </p>
        <button
          type="button"
          onClick={markAllRead}
          disabled={!loaded || unreadCount === 0}
          className={cx(
            pillBase,
            pillSize.sm,
            pill.oatmeal,
            "disabled:!opacity-100 disabled:!text-brown-2 disabled:!border-rule",
          )}
        >
          {t(locale, "notifPage.markAll")}
        </button>
      </div>

      {loaded && items.length === 0 && (
        <p className="mt-6 border border-rule bg-cream-2 px-4 py-5 text-[13px] leading-relaxed text-brown-2">
          {t(locale, "notifPage.empty")}
        </p>
      )}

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
                  {listingTitle(locale === "ar" ? item.titleAr || item.title : item.title, locale)}
                </p>
                <p className="mt-1 text-[13px] leading-relaxed break-words text-taupe">
                  {locale === "ar" ? item.bodyAr || item.body : item.body}
                </p>
                <p className="mt-1.5 text-[11.5px] text-taupe tabular-nums">
                  {relativeDays(item.at, undefined, locale)} · {formatTime(item.at, locale)}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                <Link
                  href={item.href}
                  onClick={() => markRead(item.id)}
                  className="text-[12.5px] font-semibold text-charcoal hover:underline"
                >
                  {item.type === "WELCOME" ? t(locale, "notifPage.openGuide") : t(locale, "notifPage.open")}
                </Link>
                {item.unread && (
                  <button
                    type="button"
                    onClick={() => markRead(item.id)}
                    className="text-[11.5px] text-taupe hover:text-charcoal"
                  >
                    {t(locale, "notifPage.markRead")}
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

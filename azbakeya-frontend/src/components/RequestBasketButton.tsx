"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { BasketIcon } from "@/components/icons";
import { UnreadBadge } from "@/components/UnreadBadge";
import { emptySnapshot, requestSnapshot, subscribeToRequest } from "@/lib/request-list";
import { t } from "@/lib/i18n/dictionary";
import { hrefFor } from "@/lib/i18n/locales";
import { useLocale } from "@/lib/i18n/use-locale";

/**
 * The basket, in the header, where the reader last left it.
 *
 * It reads the same browser store the shelf writes to and the request page sends from, so it costs
 * no request and works signed out - which is the point of the basket: books are gathered before
 * anybody signs in. The count only appears once there is something in it, so an empty header stays
 * quiet; the icon itself is always there, because a reader who has not added anything yet is exactly
 * the one who needs to find it.
 */
export function RequestBasketButton() {
  const locale = useLocale();
  const books = useSyncExternalStore(subscribeToRequest, requestSnapshot, emptySnapshot);
  const count = books.length;
  const label =
    count > 0
      ? t(locale, "aria.basketCount").replace("{n}", String(count))
      : t(locale, "aria.basket");

  return (
    <Link
      href={hrefFor(locale, "/request")}
      aria-label={label}
      className="relative flex size-11 items-center justify-center text-brown-2 transition-colors duration-[140ms] ease-out hover:text-brown"
    >
      <BasketIcon size={18} />
      {count > 0 && <UnreadBadge count={count} />}
    </Link>
  );
}

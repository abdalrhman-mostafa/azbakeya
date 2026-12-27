"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { addToRequest, inRequest, removeFromRequest, subscribeToRequest } from "@/lib/request-list";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { hrefFor } from "@/lib/i18n/locales";
import { cx } from "@/lib/ui";

/**
 * Add this book to the request being gathered.
 *
 * It works signed out, because gathering books is not something that needs an account - the account
 * is needed at the moment the request is sent. The button says what it did: added, and a link to the
 * request page appears beside it rather than a toast that has gone before it is read.
 */
export function AddToRequest({
  book,
  sellerName,
  className,
}: {
  book: { id: string; title: string; priceAsEntered: string; sellerId: string };
  sellerName: string;
  className?: string;
}) {
  const locale = useLocale();
  const [added, setAdded] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const sync = () => setAdded(inRequest(book.id));
    sync();
    setHydrated(true);
    return subscribeToRequest(sync);
  }, [book.id]);

  const label = added ? t(locale, "request.added") : t(locale, "request.add");

  return (
    <div className={cx("flex flex-wrap items-center gap-3", className)}>
      <button
        type="button"
        aria-pressed={added}
        onClick={() => {
          if (added) {
            removeFromRequest(book.id);
            setAdded(false);
            return;
          }
          addToRequest({
            id: book.id,
            title: book.title,
            priceAsEntered: book.priceAsEntered,
            sellerId: book.sellerId,
            sellerName,
          });
          setAdded(true);
        }}
        className={cx(
          "inline-flex min-h-11 items-center justify-center border px-5 text-[13px] font-semibold transition-colors",
          added
            ? "border-brown bg-brown text-cream"
            : "border-brown text-brown hover:bg-brown hover:text-cream",
        )}
      >
        {hydrated ? label : t(locale, "request.add")}
      </button>
      {added && (
        <Link
          href={hrefFor(locale, "/request")}
          className="text-[13px] font-medium text-brown underline decoration-rule underline-offset-4 hover:text-brown-2"
        >
          {t(locale, "request.open")}
        </Link>
      )}
    </div>
  );
}

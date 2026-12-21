"use client";

import Link from "next/link";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { buildQuery, pageWindow, type BrowseParams } from "@/lib/browse";
import { cx } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { browseBase } from "@/lib/i18n/locales";
import { usePathname } from "next/navigation";

export function Pagination({
  params,
  page,
  totalPages,
}: {
  params: BrowseParams;
  page: number;
  totalPages: number;
}) {
  const locale = useLocale();
  const pathname = usePathname();
  // The page reads right to left in Arabic, so "previous" points right and "next" points left.
  const Back = locale === "ar" ? ChevronRightIcon : ChevronLeftIcon;
  const Forward = locale === "ar" ? ChevronLeftIcon : ChevronRightIcon;
  if (totalPages <= 1) return null;

  const pages = pageWindow(page, totalPages);
  const linkClass =
    "flex size-10 items-center justify-center text-[12.5px] tabular-nums transition-colors duration-[140ms] ease-out";

  return (
    <nav
      aria-label={t(locale, "browse.pagination")}
      className="mt-10 flex flex-wrap items-center justify-center gap-1.5"
    >
      {page > 1 ? (
        <Link
          href={`${browseBase(pathname)}${buildQuery(params, { page: String(page - 1) })}`}
          aria-label={t(locale, "browse.previous")}
          className={cx(linkClass, "text-brown-2 hover:text-brown")}
        >
          <Back size={17} />
        </Link>
      ) : (
        <span className={cx(linkClass, "text-muted/40")} aria-hidden="true">
          <Back size={17} />
        </span>
      )}

      {pages.map((number, index) =>
        number === "gap" ? (
          <span
            key={`gap-${index}`}
            aria-hidden="true"
            className={cx(linkClass, "text-muted")}
          >
            …
          </span>
        ) : (
          <Link
            key={number}
            href={`${browseBase(pathname)}${buildQuery(params, { page: String(number) })}`}
            aria-current={number === page ? "page" : undefined}
            className={cx(
              linkClass,
              number === page
                ? "border-b border-accent font-semibold text-accent"
                : "text-brown-2 hover:text-brown",
            )}
          >
            {number}
          </Link>
        ),
      )}

      {page < totalPages ? (
        <Link
          href={`${browseBase(pathname)}${buildQuery(params, { page: String(page + 1) })}`}
          aria-label={t(locale, "browse.next")}
          className={cx(linkClass, "text-brown-2 hover:text-brown")}
        >
          <Forward size={17} />
        </Link>
      ) : (
        <span className={cx(linkClass, "text-muted/40")} aria-hidden="true">
          <Forward size={17} />
        </span>
      )}
    </nav>
  );
}

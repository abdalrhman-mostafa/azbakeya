"use client";

import Link from "next/link";
import { SearchIcon } from "@/components/icons";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";

export function EmptyState({
  title,
  body,
  resetHref = "/browse",
  resetLabel,
}: {
  title: string;
  body: string;
  resetHref?: string;
  resetLabel?: string;
}) {
  const locale = useLocale();
  const label = resetLabel ?? t(locale, "empty.reset");
  return (
    <div className="rounded-none bg-oatmeal px-6 py-14 text-center">
      <span className="mx-auto flex size-12 items-center justify-center rounded-none bg-cream-2 text-taupe">
        <SearchIcon size={22} />
      </span>
      <h2 className="mt-4 text-[19px] font-bold text-charcoal">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-[13.5px] leading-relaxed text-taupe">
        {body}
      </p>
      <Link
        href={resetHref}
        className={cx(pillBase, pillSize.md, pill.coral, "mt-6")}
      >
        {label}
      </Link>
    </div>
  );
}

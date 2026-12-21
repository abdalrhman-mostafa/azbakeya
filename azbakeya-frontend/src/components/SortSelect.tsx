"use client";

import { usePathname, useRouter } from "next/navigation";
import { SORT_OPTIONS, buildQuery, type BrowseParams } from "@/lib/browse";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { browseBase } from "@/lib/i18n/locales";
import { useLocale } from "@/lib/i18n/use-locale";

/** The sort values are the same in both languages; only the words differ. */
const SORT_LABELS: Record<string, StringId> = {
  recent: "sort.recent",
  "price-asc": "sort.priceAsc",
  "price-desc": "sort.priceDesc",
};

export function SortSelect({ params }: { params: BrowseParams }) {
  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();

  return (
    <div className="flex items-center gap-2">
      <label
        htmlFor="sort"
        className="hidden text-[12.5px] font-medium text-taupe sm:block"
      >
        {t(locale, "sort.label")}
      </label>
      <select
        id="sort"
        name="sort"
        value={params.sort ?? "recent"}
        onChange={(event) =>
          router.push(
            `${browseBase(pathname || "/browse")}${buildQuery(params, {
              sort: event.target.value,
              page: undefined,
            })}`,
            { scroll: false },
          )
        }
        className="h-10 rounded-none bg-oatmeal px-3.5 text-[16px] sm:text-[13px] font-semibold text-charcoal"
      >
        {SORT_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {t(locale, SORT_LABELS[option.value] ?? "sort.recent")}
          </option>
        ))}
      </select>
    </div>
  );
}

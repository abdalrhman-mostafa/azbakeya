"use client";

import { useRouter } from "next/navigation";
import { SORT_OPTIONS, buildQuery, type BrowseParams } from "@/lib/browse";

export function SortSelect({ params }: { params: BrowseParams }) {
  const router = useRouter();

  return (
    <div className="flex items-center gap-2">
      <label
        htmlFor="sort"
        className="hidden text-[12.5px] font-medium text-taupe sm:block"
      >
        Sort
      </label>
      <select
        id="sort"
        name="sort"
        value={params.sort ?? "recent"}
        onChange={(event) =>
          router.push(
            `/browse${buildQuery(params, {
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
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

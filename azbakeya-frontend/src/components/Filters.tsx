"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { SlidersIcon, XIcon } from "@/components/icons";
import { districtsOf } from "@/components/use-locations";
import type { Locations } from "@/lib/live-locations";
import type { Condition, ListingType } from "@/data/types";
import { LANGUAGES } from "@/data/user";
import { buildQuery, type BrowseParams } from "@/lib/browse";
import { chip, cx, pill, pillBase, pillSize } from "@/lib/ui";

const CONDITIONS: Condition[] = ["New", "Like New", "Good", "Acceptable"];
const LISTING_TYPES: ListingType[] = [
  "For Sale",
  "Exchange",
  "Sale or Exchange",
];
const SELLER_TYPES = ["Individual", "Bookstore"] as const;

export function Filters({
  params,
  resultCount,
  locations,
  genres,
  genreCounts,
}: {
  params: BrowseParams;
  resultCount: number;
  locations: Locations;
  /** The whole taxonomy, from GET /api/genres. The chips are built from it, not from a copy. */
  genres: { id: number; nameEn: string }[];
  genreCounts?: Map<number, number>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  function update(patch: Partial<BrowseParams>) {
    const next: BrowseParams = { ...params, ...patch, page: undefined };
    if (patch.governorate !== undefined && patch.district === undefined) {
      next.district = undefined;
    }
    router.push(`/browse${buildQuery(next)}`, { scroll: false });
  }

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const controls = (
    <FilterControls
      params={params}
      update={update}
      resultCount={resultCount}
      locations={locations}
      genres={genres}
      genreCounts={genreCounts}
    />
  );

  return (
    <>
      <div className="lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cx(pillBase, pillSize.md, pill.oatmeal, "w-full")}
        >
          <SlidersIcon size={17} />
          Filters
        </button>
      </div>

      <aside className="hidden lg:block" aria-label="Filters">
        <div className="sticky top-24 rounded-none bg-white p-5 border border-rule">
          {controls}
        </div>
      </aside>

      <div
        className={cx(
          "fixed inset-0 z-80 lg:hidden",
          open ? "pointer-events-auto" : "pointer-events-none",
        )}
        aria-hidden={!open}
      >
        <div
          onClick={() => setOpen(false)}
          className={cx(
            "absolute inset-0 bg-charcoal/25 transition-opacity duration-[140ms] ease-out",
            open ? "opacity-100" : "opacity-0",
          )}
        />
        <div
          className={cx(
            "absolute inset-y-0 left-0 flex w-[min(21rem,92vw)] flex-col bg-ivory transition-transform duration-[240ms] [transition-timing-function:var(--ease-drawer)]",
            open ? "translate-x-0" : "-translate-x-full",
          )}
        >
          <div className="flex items-center justify-between px-5 py-4">
            <p className="text-[15px] font-bold text-charcoal">Filters</p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close filters"
              className="flex size-10 items-center justify-center rounded-none bg-oatmeal text-charcoal"
            >
              <XIcon size={18} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-6">
            {controls}
          </div>
          <div className="border-t border-sand/60 p-4">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className={cx(pillBase, pillSize.lg, pill.lavender, "w-full")}
            >
              Show {resultCount} {resultCount === 1 ? "book" : "books"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

function FilterControls({
  params,
  update,
  resultCount,
  locations,
  genres,
  genreCounts,
}: {
  params: BrowseParams;
  update: (patch: Partial<BrowseParams>) => void;
  resultCount: number;
  locations: Locations;
  genres: { id: number; nameEn: string }[];
  genreCounts?: Map<number, number>;
}) {
  const districts = districtsOf(locations, params.governorate ?? "");
  const hasFilters = Boolean(
    params.q ||
      params.genre ||
      params.governorate ||
      params.district ||
      params.min ||
      params.max ||
      params.condition ||
      params.language ||
      params.listingType ||
      params.sellerType,
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-semibold text-charcoal tabular-nums">
          {resultCount} {resultCount === 1 ? "result" : "results"}
        </p>
        {hasFilters && (
          <button
            type="button"
            onClick={() =>
              update({
                q: undefined,
                genre: undefined,
                governorate: undefined,
                district: undefined,
                min: undefined,
                max: undefined,
                condition: undefined,
                language: undefined,
                listingType: undefined,
                sellerType: undefined,
              })
            }
            className="rounded-none px-2 py-1 text-[12.5px] font-semibold text-coral transition-colors duration-[140ms] hover:bg-coral/10"
          >
            Clear Filters
          </button>
        )}
      </div>

      <Field label="Genre">
        <div className="flex flex-wrap gap-1.5">
          {genres.map((genre) => {
            const name = genre.nameEn;
            const active = params.genre === name;
            return (
              <button
                key={genre.id}
                type="button"
                aria-pressed={active}
                onClick={() => update({ genre: active ? undefined : name })}
                className={cx(
                  chip,
                  active
                    ? "bg-lavender text-white"
                    : "bg-oatmeal text-charcoal hover:bg-sand",
                )}
              >
                {name}
                {genreCounts && (
                  <span className="ml-1.5 tabular-nums opacity-70">{genreCounts.get(genre.id) ?? 0}</span>
                )}
              </button>
            );
          })}
        </div>
      </Field>

      <Field label="Governorate" htmlFor="filter-governorate">
        <select
          id="filter-governorate"
          name="governorate"
          value={params.governorate ?? ""}
          onChange={(event) =>
            update({ governorate: event.target.value || undefined })
          }
          className="h-11 w-full rounded-none bg-oatmeal px-3 text-[13.5px] text-charcoal"
        >
          <option value="">All governorates</option>
          {locations.governorates.map((g) => (
            <option key={g.id} value={g.name}>
              {g.name}
            </option>
          ))}
        </select>
      </Field>

      <Field label="District" htmlFor="filter-district">
        <select
          id="filter-district"
          name="district"
          value={params.district ?? ""}
          disabled={!params.governorate}
          onChange={(event) =>
            update({ district: event.target.value || undefined })
          }
          className="h-11 w-full rounded-none bg-oatmeal px-3 text-[13.5px] text-charcoal disabled:opacity-50"
        >
          <option value="">
            {params.governorate ? "All districts" : "Choose a governorate first"}
          </option>
          {districts.map((d) => (
            <option key={d.id} value={d.name}>
              {d.name}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Price range (EGP)">
        <div className="flex items-center gap-2">
          <input
            type="number"
            inputMode="numeric"
            min={0}
            name="min"
            aria-label="Minimum price in EGP"
            placeholder="Min"
            defaultValue={params.min ?? ""}
            onBlur={(event) => update({ min: event.target.value || undefined })}
            className="h-11 w-full rounded-none bg-oatmeal px-3 text-[13.5px] text-charcoal tabular-nums"
          />
          <span className="text-taupe">–</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            name="max"
            aria-label="Maximum price in EGP"
            placeholder="Max"
            defaultValue={params.max ?? ""}
            onBlur={(event) => update({ max: event.target.value || undefined })}
            className="h-11 w-full rounded-none bg-oatmeal px-3 text-[13.5px] text-charcoal tabular-nums"
          />
        </div>
      </Field>

      <Field label="Condition">
        <div className="flex flex-wrap gap-1.5">
          {CONDITIONS.map((condition) => {
            const active = params.condition === condition;
            return (
              <button
                key={condition}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  update({ condition: active ? undefined : condition })
                }
                className={cx(
                  chip,
                  active
                    ? "bg-lavender text-white"
                    : "bg-oatmeal text-charcoal hover:bg-sand",
                )}
              >
                {condition}
              </button>
            );
          })}
        </div>
      </Field>

      <Field label="Language" htmlFor="filter-language">
        <select
          id="filter-language"
          name="language"
          value={params.language ?? ""}
          onChange={(event) =>
            update({ language: event.target.value || undefined })
          }
          className="h-11 w-full rounded-none bg-oatmeal px-3 text-[13.5px] text-charcoal"
        >
          <option value="">Any language</option>
          {LANGUAGES.map((language) => (
            <option key={language} value={language}>
              {language}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Listing type">
        <div className="flex flex-wrap gap-1.5">
          {LISTING_TYPES.map((type) => {
            const active = params.listingType === type;
            return (
              <button
                key={type}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  update({ listingType: active ? undefined : type })
                }
                className={cx(
                  chip,
                  active
                    ? "bg-lavender text-white"
                    : "bg-oatmeal text-charcoal hover:bg-sand",
                )}
              >
                {type}
              </button>
            );
          })}
        </div>
      </Field>

      <Field label="Seller type">
        <div className="flex flex-wrap gap-1.5">
          {SELLER_TYPES.map((type) => {
            const active = params.sellerType === type;
            return (
              <button
                key={type}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  update({ sellerType: active ? undefined : type })
                }
                className={cx(
                  chip,
                  active
                    ? "bg-lavender text-white"
                    : "bg-oatmeal text-charcoal hover:bg-sand",
                )}
              >
                {type}
              </button>
            );
          })}
        </div>
      </Field>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={htmlFor}
        className="mb-2 block text-[12px] font-semibold text-taupe"
      >
        {label}
      </label>
      {children}
    </div>
  );
}

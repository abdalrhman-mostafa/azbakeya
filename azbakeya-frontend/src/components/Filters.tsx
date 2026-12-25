"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDownIcon, XIcon } from "@/components/icons";
import { closeFilters, openFilters, useFiltersPanel } from "@/components/filters-panel";
import { districtsOf } from "@/components/use-locations";
import type { Locations } from "@/lib/live-locations";
import type { Condition, ListingType } from "@/data/types";
import { LANGUAGES } from "@/data/user";
import { buildQuery, type BrowseParams } from "@/lib/browse";
import { chip, cx, pill, pillBase, pillSize } from "@/lib/ui";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { browseBase } from "@/lib/i18n/locales";
import { BOOK_LANGUAGE_WORD, CONDITION_WORD, LISTING_TYPE_WORD, SELLER_TYPE_WORD } from "@/lib/i18n/words";

const CONDITIONS: Condition[] = ["New", "Like New", "Good", "Acceptable"];
const LISTING_TYPES: ListingType[] = [
  "For Sale",
  "Exchange",
  "Sale or Exchange",
];
const SELLER_TYPES = ["Individual", "Bookstore"] as const;

/** How many genres show before See more. The rest are one press away. */
const GENRE_PREVIEW = 6;

/** A place's own name in the reader's language; the API stores both. */
function placeName(locale: string, place: { name: string; nameAr?: string }): string {
  return locale === "ar" && place.nameAr ? place.nameAr : place.name;
}

export function Filters({
  params,
  resultCount,
  locations,
  genres,
  genreCounts,
  stockedGovernorates,
}: {
  params: BrowseParams;
  resultCount: number;
  locations: Locations;
  /** The whole taxonomy, from GET /api/genres, already in the API's importance order. */
  genres: { id: number; nameEn: string; nameAr?: string }[];
  genreCounts?: Map<number, number>;
  /** Governorates that hold at least one listing; null when the page could not find out. */
  stockedGovernorates?: Set<number> | null;
}) {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const router = useRouter();
  const pathname = usePathname();
  const { open, focus: focusKey } = useFiltersPanel();
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  // The chip that opened the drawer brings its own section into view, so the tap lands where the
  // label promised instead of at the top of the list.
  useEffect(() => {
    if (!open || !focusKey) return;
    const target = scrollerRef.current?.querySelector<HTMLElement>(`[data-filter="${focusKey}"]`);
    target?.scrollIntoView({ block: "start" });
  }, [open, focusKey]);

  function update(patch: Partial<BrowseParams>) {
    const next: BrowseParams = { ...params, ...patch, page: undefined };
    if (patch.governorate !== undefined && patch.district === undefined) {
      next.district = undefined;
    }
    router.push(`${browseBase(pathname)}${buildQuery(next)}`, { scroll: false });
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
      stockedGovernorates={stockedGovernorates}
    />
  );

  return (
    <>
      <aside className="hidden lg:block" aria-label={tr("browse.filters")}>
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
          onClick={() => closeFilters()}
          className={cx(
            "absolute inset-0 bg-charcoal/25 transition-opacity duration-[140ms] ease-out",
            open ? "opacity-100" : "opacity-0",
          )}
        />
        <div
          className={cx(
            // the panel leaves from the reader's own edge: right in Arabic, left in English
            "absolute inset-y-0 start-0 flex w-[min(21rem,92vw)] flex-col bg-ivory transition-transform duration-[240ms] [transition-timing-function:var(--ease-drawer)]",
            open ? "translate-x-0" : "-translate-x-full rtl:translate-x-full",
          )}
        >
          {/* the drawer slides; its controls settle in 40ms behind it, so the panel arrives first */}
          <div className="panel-reveal flex h-full min-h-0 flex-col" data-open={open}>
            <div className="flex items-center justify-between px-5 py-4">
              <p className="text-[15px] font-bold text-charcoal">{tr("browse.filters")}</p>
              <button
                type="button"
                onClick={() => closeFilters()}
                aria-label={tr("browse.closeFilters")}
                className="flex size-10 items-center justify-center rounded-none bg-oatmeal text-charcoal"
              >
                <XIcon size={18} />
              </button>
            </div>
            <div ref={scrollerRef} className="flex-1 overflow-y-auto overscroll-contain px-5 pb-6">
              {controls}
            </div>
            <div className="border-t border-sand/60 p-4">
              <button
                type="button"
                onClick={() => closeFilters()}
                className={cx(pillBase, pillSize.lg, pill.lavender, "w-full")}
              >
                {countLabel(resultCount, {
                  one: tr("browse.showBookOne"),
                  few: tr("browse.showBooksFew"),
                  many: tr("browse.showBooks"),
                })}
              </button>
            </div>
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
  stockedGovernorates,
}: {
  params: BrowseParams;
  update: (patch: Partial<BrowseParams>) => void;
  resultCount: number;
  locations: Locations;
  genres: { id: number; nameEn: string; nameAr?: string }[];
  genreCounts?: Map<number, number>;
  stockedGovernorates?: Set<number> | null;
}) {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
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
          {countLabel(resultCount, {
            one: tr("browse.resultOne"),
            few: tr("browse.resultsFew"),
            many: tr("browse.results"),
          })}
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
            {tr("browse.clear")}
          </button>
        )}
      </div>

      <Field label={tr("browse.genre")} name="genre">
        <GenreChips
          genres={genres}
          genreCounts={genreCounts}
          selected={params.genre}
          onSelect={(name) => update({ genre: name })}
        />
      </Field>

      <Field label={tr("browse.governorate")} htmlFor="filter-governorate" name="area">
        <select
          id="filter-governorate"
          name="governorate"
          value={params.governorate ?? ""}
          onChange={(event) =>
            update({ governorate: event.target.value || undefined })
          }
          className="h-11 w-full rounded-none bg-oatmeal px-3 text-[16px] sm:text-[13.5px] text-charcoal"
        >
          <option value="">{tr("browse.allGovernorates")}</option>
          {/* Only the governorates that hold a listing, plus the one already chosen: a select of
              27 options, 24 of them empty, is a filter that mostly leads nowhere. */}
          {locations.governorates
            .filter(
              (g) =>
                !stockedGovernorates ||
                stockedGovernorates.has(g.id) ||
                g.name === params.governorate,
            )
            .map((g) => (
              <option key={g.id} value={g.name}>
                {placeName(locale, g)}
              </option>
            ))}
        </select>
      </Field>

      <Field label={tr("browse.district")} htmlFor="filter-district" name="area-district">
        <select
          id="filter-district"
          name="district"
          value={params.district ?? ""}
          disabled={!params.governorate}
          onChange={(event) =>
            update({ district: event.target.value || undefined })
          }
          className="h-11 w-full rounded-none bg-oatmeal px-3 text-[16px] sm:text-[13.5px] text-charcoal disabled:opacity-50"
        >
          <option value="">
            {params.governorate ? tr("browse.allDistricts") : tr("browse.chooseGovernorate")}
          </option>
          {districts.map((d) => (
            <option key={d.id} value={d.name}>
              {placeName(locale, d)}
            </option>
          ))}
        </select>
      </Field>

      <Field label={tr("browse.priceRange")} name="price">
        <div className="flex items-center gap-2">
          <input
            type="number"
            inputMode="numeric"
            min={0}
            name="min"
            aria-label={tr("browse.minPrice")}
            placeholder={tr("browse.priceFrom")}
            defaultValue={params.min ?? ""}
            onBlur={(event) => update({ min: event.target.value || undefined })}
            className="h-11 w-full rounded-none bg-oatmeal px-3 text-[16px] sm:text-[13.5px] text-charcoal tabular-nums"
          />
          <span className="text-taupe">–</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            name="max"
            aria-label={tr("browse.maxPrice")}
            placeholder={tr("browse.priceTo")}
            defaultValue={params.max ?? ""}
            onBlur={(event) => update({ max: event.target.value || undefined })}
            className="h-11 w-full rounded-none bg-oatmeal px-3 text-[16px] sm:text-[13.5px] text-charcoal tabular-nums"
          />
        </div>
      </Field>

      <Field label={tr("browse.condition")} name="condition">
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
                {tr(CONDITION_WORD[condition])}
              </button>
            );
          })}
        </div>
      </Field>

      <Field label={tr("browse.language")} htmlFor="filter-language" name="language">
        <select
          id="filter-language"
          name="language"
          value={params.language ?? ""}
          onChange={(event) =>
            update({ language: event.target.value || undefined })
          }
          className="h-11 w-full rounded-none bg-oatmeal px-3 text-[16px] sm:text-[13.5px] text-charcoal"
        >
          <option value="">{tr("browse.anyLanguage")}</option>
          {LANGUAGES.map((language) => (
            <option key={language} value={language}>
              {tr(BOOK_LANGUAGE_WORD[language])}
            </option>
          ))}
        </select>
      </Field>

      <Field label={tr("browse.listingType")} name="listing">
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
                {tr(LISTING_TYPE_WORD[type])}
              </button>
            );
          })}
        </div>
      </Field>

      <Field label={tr("browse.sellerType")} name="seller">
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
                {tr(SELLER_TYPE_WORD[type])}
              </button>
            );
          })}
        </div>
      </Field>
    </div>
  );
}

/**
 * The genre chips, six at rest.
 *
 * The order is the taxonomy's own importance order, which the API sends with the genres
 * (catalog.genres.importance_rank, migration 009): fiction first, because that is what a used-book
 * market actually sells. Nothing here keeps a second copy of that order to drift out of date.
 *
 * The six shown are the first six by that order that hold at least one listing, so the row never
 * opens on an empty shelf; if fewer than six hold stock, the rest of the row is filled from the
 * importance order anyway. The remainder sit behind See more and come back in place. A genre that
 * is filtering the page is never hidden by the collapse: if it falls outside the visible six it
 * stays in the list anyway, so the buyer can always see and clear what they picked.
 */
function GenreChips({
  genres,
  genreCounts,
  selected,
  onSelect,
}: {
  genres: { id: number; nameEn: string; nameAr?: string }[];
  genreCounts?: Map<number, number>;
  selected?: string;
  onSelect: (name: string | undefined) => void;
}) {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const [expanded, setExpanded] = useState(false);
  const listId = useId();

  // The API's order is the order. Counts decide which of those genres fill the six slots, not the
  // order they sit in.
  const ranked = genres;
  const countOf = (genre: { id: number }) => genreCounts?.get(genre.id) ?? 0;
  const withListings = genreCounts
    ? ranked.filter((genre) => countOf(genre) > 0)
    : ranked;
  const withoutListings = genreCounts
    ? ranked.filter((genre) => countOf(genre) === 0)
    : [];
  const preview = [...withListings, ...withoutListings].slice(0, GENRE_PREVIEW);
  const collapsible = ranked.length > GENRE_PREVIEW;
  const selectedGenre = selected
    ? ranked.find((genre) => genre.nameEn === selected)
    : undefined;

  let visible = ranked;
  if (collapsible && !expanded) {
    const pinned =
      selectedGenre && !preview.some((genre) => genre.id === selectedGenre.id)
        ? selectedGenre
        : undefined;
    visible = pinned
      ? ranked.filter((genre) => preview.includes(genre) || genre.id === pinned.id)
      : preview;
  }

  return (
    <div>
      <div id={listId} className="flex flex-wrap gap-1.5">
        {visible.map((genre) => {
          const name = genre.nameEn;
          const label = locale === "ar" && genre.nameAr ? genre.nameAr : name;
          const active = selected === name;
          return (
            <button
              key={genre.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(active ? undefined : name)}
              className={cx(
                chip,
                active
                  ? "bg-lavender text-white"
                  : "bg-oatmeal text-charcoal hover:bg-sand",
              )}
            >
              {label}
              {genreCounts && (
                <span className="ml-1.5 tabular-nums opacity-70">
                  {genreCounts.get(genre.id) ?? 0}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {collapsible && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          aria-controls={listId}
          className="mt-2.5 inline-flex items-center gap-1.5 rounded-none border-b border-rule-2 px-0.5 pb-0.5 text-[11px] font-medium tracking-[0.14em] uppercase text-brown-2 transition-colors duration-[140ms] ease-out hover:border-brown hover:text-brown"
        >
          {expanded ? tr("browse.seeLess") : tr("browse.seeMore")}
          {!expanded && (
            <span aria-hidden="true" className="tabular-nums text-muted">
              {ranked.length - visible.length}
            </span>
          )}
          <ChevronDownIcon
            size={13}
            className={cx(
              "transition-transform duration-[140ms] ease-out",
              expanded && "rotate-180",
            )}
          />
        </button>
      )}
    </div>
  );
}

function Field({
  label,
  htmlFor,
  name,
  children,
}: {
  label: string;
  htmlFor?: string;
  /** The drawer's anchor for the phone chip that opens this section. */
  name?: string;
  children: React.ReactNode;
}) {
  return (
    <div data-filter={name}>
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

/**
 * A counted noun in the reader's language. Arabic changes the noun again from eleven, where the
 * number takes the singular accusative; English only has one and the rest.
 */
function countLabel(
  n: number,
  forms: { one: string; few: string; many: string },
): string {
  const form = n === 1 ? forms.one : n >= 3 && n <= 10 ? forms.few : forms.many;
  return form.replace("{n}", String(n));
}

/**
 * The phone's way into the filters: one button, in the row with the sort control, the same size and
 * the same shape as it.
 *
 * It replaces five chips that each opened the same panel at a different section. One button hides
 * which families are set, so the button itself says how many are: a filled state and a count, and
 * the chips row above the results still lists them by name with their own clear links.
 */
export function FiltersButton({
  activeCount,
  className,
}: {
  /** How many filters are applied, from the same chips row the page already builds. */
  activeCount: number;
  className?: string;
}) {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const { open } = useFiltersPanel();
  const active = activeCount > 0;

  return (
    <button
      type="button"
      onClick={() => openFilters()}
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-label={
        active
          ? `${tr("browse.filtersButton")}: ${activeCount}. ${tr("browse.openFilters")}.`
          : `${tr("browse.filtersButton")}. ${tr("browse.openFilters")}.`
      }
      className={cx(
        "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-none px-2.5 text-[13px] font-semibold whitespace-nowrap transition-colors duration-[140ms] sm:gap-2 sm:px-3.5",
        active ? "bg-brown text-cream-2 hover:bg-brown-2" : "bg-oatmeal text-charcoal hover:bg-sand",
        className,
      )}
    >
      {tr("browse.filtersButton")}
      {active && (
        <span className="inline-flex size-[18px] items-center justify-center rounded-full bg-cream-2 text-[11px] font-semibold text-brown tabular-nums">
          {activeCount}
        </span>
      )}
      <ChevronDownIcon size={12} className={active ? "text-rule" : "text-taupe"} />
    </button>
  );
}

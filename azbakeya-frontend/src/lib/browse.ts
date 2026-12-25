import type { BookListing, Seller, SellerType } from "@/data/types";
import type { StringId } from "@/lib/i18n/dictionary";
import type { BookLanguage, Condition, ListingType } from "@/data/types";

export const PAGE_SIZE = 8;

/**
 * How the catalogue can be ordered.
 *
 * Every field carries both directions, because the reader chooses the key and the order in one
 * press: the two arrows beside a row in the sort list are exactly these two. `state` is what the
 * button says while the field is in force, so the control never shows a word the list would
 * disagree with.
 */
export type SortKey = "recent" | "price" | "pages" | "published";
export type SortDirection = "asc" | "desc";

export interface SortChoice {
  key: SortKey;
  direction: SortDirection;
}

export interface SortField {
  key: SortKey;
  /** The row's own word in the list: "السعر". */
  label: StringId;
  /** What the button says when this field is in force: "السعر: من الأقل". */
  state: Record<SortDirection, StringId>;
}

export const SORT_FIELDS: SortField[] = [
  {
    key: "recent",
    label: "sort.field.recent",
    state: { asc: "sort.oldest", desc: "sort.recent" },
  },
  {
    key: "price",
    label: "sort.field.price",
    state: { asc: "sort.priceAsc", desc: "sort.priceDesc" },
  },
  {
    key: "pages",
    label: "sort.field.pages",
    state: { asc: "sort.pagesAsc", desc: "sort.pagesDesc" },
  },
  {
    key: "published",
    label: "sort.field.published",
    state: { asc: "sort.publishedAsc", desc: "sort.publishedDesc" },
  },
];

export const DEFAULT_SORT: SortChoice = { key: "recent", direction: "desc" };

/**
 * Every value the address bar may carry, with the choice it means. `recent` is the value the site
 * has always used for its default order, so links already in the wild keep meaning what they meant.
 */
const SORT_VALUES: Record<string, SortChoice> = {
  recent: { key: "recent", direction: "desc" },
  "recent-desc": { key: "recent", direction: "desc" },
  "recent-asc": { key: "recent", direction: "asc" },
  oldest: { key: "recent", direction: "asc" },
  "price-asc": { key: "price", direction: "asc" },
  "price-desc": { key: "price", direction: "desc" },
  "pages-asc": { key: "pages", direction: "asc" },
  "pages-desc": { key: "pages", direction: "desc" },
  "published-asc": { key: "published", direction: "asc" },
  "published-desc": { key: "published", direction: "desc" },
};

/** A missing or unreadable value is the default order, never an error page. */
export function parseSort(value: string | undefined): SortChoice {
  return (value && SORT_VALUES[value]) || DEFAULT_SORT;
}

/** The address bar's form of a choice. The default order carries no parameter at all. */
export function sortParam(choice: SortChoice): string | undefined {
  if (choice.key === "recent") return choice.direction === "desc" ? undefined : "recent-asc";
  return `${choice.key}-${choice.direction}`;
}

/** The sentence the sort button shows for the order in force. */
export function sortStateId(choice: SortChoice): StringId {
  const field = SORT_FIELDS.find((entry) => entry.key === choice.key) ?? SORT_FIELDS[0];
  return field.state[choice.direction];
}

export interface BrowseParams {
  q?: string;
  genre?: string;
  governorate?: string;
  district?: string;
  min?: string;
  max?: string;
  condition?: string;
  language?: string;
  listingType?: string;
  sellerType?: string;
  sort?: string;
  page?: string;
}

export function normaliseSearch(value: string): string {
  return value.trim().toLowerCase();
}

export function matchesQuery(book: BookListing, rawQuery: string): boolean {
  const q = normaliseSearch(rawQuery);
  if (!q) return true;
  const haystack = [
    book.title,
    book.titleAr ?? "",
    book.author,
    book.authorAr ?? "",
    book.isbn ?? "",
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

export function sellerTypeMap(sellers: Seller[]): Record<string, SellerType> {
  return Object.fromEntries(sellers.map((s) => [s.id, s.type]));
}

export function filterListings(
  books: BookListing[],
  params: BrowseParams,
  sellerTypes: Record<string, SellerType> = {},
): BookListing[] {
  const min = params.min ? Number(params.min) : null;
  const max = params.max ? Number(params.max) : null;

  return books.filter((book) => {
    if (book.status !== "Active") return false;
    if (params.q && !matchesQuery(book, params.q)) return false;
    if (params.genre && book.genre !== params.genre) return false;
    if (params.governorate && book.governorate !== params.governorate) {
      return false;
    }
    if (params.district && book.district !== params.district) return false;
    if (params.condition && book.condition !== params.condition) return false;
    if (params.language && book.language !== params.language) return false;
    if (params.listingType && book.listingType !== params.listingType) {
      return false;
    }
    if (
      params.sellerType &&
      sellerTypes[book.sellerId] !== params.sellerType
    ) {
      return false;
    }
    // Exchange-only listings have no price, so a price range excludes them.
    if (min !== null && !Number.isNaN(min)) {
      if (book.priceEgp === null || book.priceEgp < min) return false;
    }
    if (max !== null && !Number.isNaN(max)) {
      if (book.priceEgp === null || book.priceEgp > max) return false;
    }
    return true;
  });
}

/**
 * The same order held in memory, for the surfaces that already carry a page of listings (the home
 * shelf, a seller's own list). Browse itself orders in the API, where paging can see the whole set.
 */
export function sortListings(books: BookListing[], sort: string | undefined) {
  const { key, direction } = parseSort(sort);
  const sign = direction === "asc" ? 1 : -1;

  const value = (book: BookListing): number | string | null => {
    switch (key) {
      case "price":
        return book.priceEgp;
      case "pages":
        return book.pageCount ?? null;
      // A listing carries no publication year yet, so the nearest order for that key is the one the
      // catalogue is built on. Both cases are named so a new sort key is a compile error here rather
      // than a silent fall-through to the date order.
      case "recent":
      case "published":
        return book.listedAt;
      default: {
        const _exhaustive: never = key;
        return _exhaustive;
      }
    }
  };

  return [...books].sort((a, b) => {
    const left = value(a);
    const right = value(b);
    // A book with no number for this key sits at the end whichever way the list runs: an empty
    // field is not the cheapest price or the newest date.
    if (left === null && right === null) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    if (typeof left === "number" && typeof right === "number") return (left - right) * sign;
    return String(left).localeCompare(String(right)) * sign;
  });
}

export function activeFilterChips(params: BrowseParams): {
  key: keyof BrowseParams;
  label: string;
}[] {
  const chips: { key: keyof BrowseParams; label: string }[] = [];
  if (params.q) chips.push({ key: "q", label: `“${params.q}”` });
  if (params.genre) chips.push({ key: "genre", label: params.genre });
  if (params.governorate)
    chips.push({ key: "governorate", label: params.governorate });
  if (params.district)
    chips.push({ key: "district", label: params.district });
  if (params.condition)
    chips.push({ key: "condition", label: params.condition });
  if (params.language) chips.push({ key: "language", label: params.language });
  if (params.listingType)
    chips.push({ key: "listingType", label: params.listingType });
  if (params.sellerType)
    chips.push({ key: "sellerType", label: params.sellerType });
  if (params.min) chips.push({ key: "min", label: `From ${params.min} EGP` });
  if (params.max) chips.push({ key: "max", label: `Up to ${params.max} EGP` });
  return chips;
}

export function buildQuery(
  params: BrowseParams,
  overrides: Partial<BrowseParams> = {},
): string {
  const merged = { ...params, ...overrides };
  const search = new URLSearchParams();
  (
    [
      "q",
      "genre",
      "governorate",
      "district",
      "min",
      "max",
      "condition",
      "language",
      "listingType",
      "sellerType",
      "sort",
      "page",
    ] as const
  ).forEach((key) => {
    const value = merged[key];
    if (value) search.set(key, String(value));
  });
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export function readParam(
  value: string | string[] | undefined,
): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

/**
 * The page numbers worth showing: the first, the last, and a window around the page you are on.
 *
 * Every page used to be rendered, so a catalogue with eighty pages put eighty links in a row that
 * never wrapped: on a phone that row was wider than the screen and dragged the whole page with it.
 * A gap is one ellipsis, not a link.
 */
export function pageWindow(page: number, totalPages: number, span = 2): (number | "gap")[] {
  const wanted = new Set<number>([1, totalPages]);
  for (let candidate = page - span; candidate <= page + span; candidate += 1) {
    if (candidate >= 1 && candidate <= totalPages) wanted.add(candidate);
  }

  const sorted = [...wanted].sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  let previous = 0;
  for (const number of sorted) {
    if (previous !== 0 && number - previous > 1) out.push("gap");
    out.push(number);
    previous = number;
  }
  return out;
}

/** The live lists a filter value is checked against. */
export interface FilterRefs {
  genres: { slug: string; nameEn: string; nameAr?: string | null }[];
  governorates: { name: string }[];
}

/** A value the page could not resolve, kept so the page can say which one it ignored. */
export interface DroppedFilter {
  key: keyof BrowseParams;
  value: string;
}

/**
 * The values a filter may carry, each map exhaustive over the API's own union so a value added there
 * fails to compile here until the resolver knows it. They are declared beside the resolver rather
 * than read from the word maps because this file is loaded by the unit tests through plain Node,
 * where "@/..." does not resolve: a runtime alias import here breaks `npm test`.
 */
const CONDITION_VALUES: Record<Condition, true> = { New: true, "Like New": true, Good: true, Acceptable: true };
const LISTING_TYPE_VALUES: Record<ListingType, true> = { "For Sale": true, Exchange: true, "Sale or Exchange": true };
const SELLER_TYPE_VALUES: Record<SellerType, true> = { Individual: true, Bookstore: true };
const LANGUAGE_VALUES: Record<BookLanguage, true> = { English: true, Arabic: true, French: true, German: true };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const matchOne = (values: string[], value: string) => values.find((candidate) => same(candidate, value));

/**
 * Turns what the address bar says into filters the catalogue can actually apply.
 *
 * A value that resolves to nothing used to be passed on anyway: `?genre=fiction` (the slug the
 * genre API publishes beside "Fiction") rendered a "fiction" chip, filtered nothing, and showed the
 * whole catalogue under it, while the sidebar beside it said FICTION holds 7. A price that was not
 * a number emptied the catalogue and told the reader nothing matched.
 *
 * So every value is matched here, case-insensitively and against both the slug and the display
 * name, and anything that still resolves to nothing is dropped and reported. What comes back is the
 * only thing the page may filter by or draw a chip from, so the chip strip and the count cannot
 * disagree.
 */
export function resolveBrowseParams(
  raw: BrowseParams,
  refs: FilterRefs,
): { params: BrowseParams; dropped: DroppedFilter[] } {
  const params: BrowseParams = { ...raw };
  const dropped: DroppedFilter[] = [];
  const drop = (key: keyof BrowseParams) => {
    const value = raw[key];
    delete params[key];
    if (value) dropped.push({ key, value });
  };

  if (raw.genre) {
    const hit = refs.genres.find(
      (genre) =>
        same(genre.slug, raw.genre!) ||
        same(genre.nameEn, raw.genre!) ||
        (genre.nameAr ? same(genre.nameAr, raw.genre!) : false),
    );
    if (hit) params.genre = hit.nameEn;
    else drop("genre");
  }
  if (raw.governorate) {
    const hit = refs.governorates.find((place) => same(place.name, raw.governorate!));
    if (hit) params.governorate = hit.name;
    else drop("governorate");
  }
  for (const [key, values] of [
    ["condition", Object.keys(CONDITION_VALUES)],
    ["listingType", Object.keys(LISTING_TYPE_VALUES)],
    ["sellerType", Object.keys(SELLER_TYPE_VALUES)],
    ["language", Object.keys(LANGUAGE_VALUES)],
  ] as [keyof BrowseParams, string[]][]) {
    const value = raw[key];
    if (!value) continue;
    const hit = matchOne(values, value);
    if (hit) params[key] = hit;
    else drop(key);
  }
  for (const key of ["min", "max"] as const) {
    const value = raw[key];
    if (!value) continue;
    const number = Number(value);
    if (Number.isFinite(number) && number >= 0) params[key] = String(number);
    else drop(key);
  }
  if (raw.page) {
    const number = Number(raw.page);
    if (Number.isInteger(number) && number >= 1) params.page = String(number);
    else drop("page");
  }
  return { params, dropped };
}

/** How the page names the values it ignored, for the sentence it shows the reader. */
export function describeDropped(dropped: DroppedFilter[]): string {
  return dropped.map((entry) => `“${entry.value}”`).join(", ");
}

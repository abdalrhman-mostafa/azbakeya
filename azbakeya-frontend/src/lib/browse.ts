import type { BookListing, Seller, SellerType } from "@/data/types";

export const PAGE_SIZE = 8;

export const SORT_OPTIONS = [
  { value: "recent", label: "Recently listed" },
  { value: "price-asc", label: "Price: Low to High" },
  { value: "price-desc", label: "Price: High to Low" },
] as const;

export type SortValue = (typeof SORT_OPTIONS)[number]["value"];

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

export function sortListings(books: BookListing[], sort: string | undefined) {
  const copy = [...books];
  switch (sort) {
    case "price-asc":
      return copy.sort(
        (a, b) => (a.priceEgp ?? Infinity) - (b.priceEgp ?? Infinity),
      );
    case "price-desc":
      return copy.sort((a, b) => (b.priceEgp ?? -1) - (a.priceEgp ?? -1));
    default:
      return copy.sort((a, b) => b.listedAt.localeCompare(a.listedAt));
  }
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

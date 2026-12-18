import type { BrowseParams } from "@/lib/browse";

const GENRE_IDS: Record<string, number> = {
  Fiction: 1,
  Education: 3,
  History: 8,
  Science: 9,
  "Self-Development": 7,
  Children: 5,
  Other: 12,
};

const CONDITION_IDS: Record<string, string> = {
  New: "NEW",
  "Like New": "LIKE_NEW",
  Good: "GOOD",
  Acceptable: "ACCEPTABLE",
};

const TYPE_IDS: Record<string, string> = {
  "For Sale": "SALE",
  Exchange: "EXCHANGE",
  "Sale or Exchange": "BOTH",
};

const LANGUAGE_IDS: Record<string, string> = {
  Arabic: "ar",
  English: "en",
  French: "fr",
  German: "de",
};

const SORTS: Record<string, string> = {
  newest: "newest",
  "price-asc": "price_asc",
  "price-desc": "price_desc",
};

export interface ApiQueryOptions {
  page?: number;
  pageSize?: number;
  /** Resolved from the live governorate list; the API filters by id, not by name. */
  governorateId?: number;
  districtId?: number;
}

/**
 * Turns the browse page's filter state into the API's query string. Every filter the API knows how
 * to apply is applied there, so pagination counts and the 60-row window are correct.
 */
export function toApiQuery(params: BrowseParams, options: ApiQueryOptions = {}): string {
  const query = new URLSearchParams();
  const set = (key: string, value: string | number | undefined) => {
    if (value !== undefined && value !== "") query.set(key, String(value));
  };

  set("q", params.q);
  set("language", params.language ? LANGUAGE_IDS[params.language] : undefined);
  set("condition", params.condition ? CONDITION_IDS[params.condition] : undefined);
  set("listingType", params.listingType ? TYPE_IDS[params.listingType] : undefined);
  set("sellerType", params.sellerType?.toUpperCase());
  set("minPrice", params.min);
  set("maxPrice", params.max);
  set("sort", params.sort ? SORTS[params.sort] : undefined);
  set("genreId", params.genre ? GENRE_IDS[params.genre] : undefined);
  set("governorateId", options.governorateId);
  set("districtId", options.districtId);
  set("page", options.page);
  query.set("pageSize", String(options.pageSize ?? 60));

  return query.toString();
}

export { GENRE_IDS, CONDITION_IDS, TYPE_IDS, LANGUAGE_IDS };

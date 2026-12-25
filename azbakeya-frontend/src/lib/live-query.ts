import { parseSort, type BrowseParams, type SortChoice } from "@/lib/browse";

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

/**
 * The order name the API is asked for.
 *
 * The API answers newest, price_asc and price_desc today. The sort list also offers page count and
 * publication date, and the names they will use are pages_asc / pages_desc and published_asc /
 * published_desc. Those two are the contract for the API half of this work, and they are not sent
 * yet: the API refuses a sort value it does not know with a 400, which would cost the reader the
 * whole page. Until it answers them, a key it has never heard of is asked for as newest, the order
 * the page already had.
 */
export function apiSort(choice: SortChoice): string {
  if (choice.key === "price") return choice.direction === "asc" ? "price_asc" : "price_desc";
  return "newest";
}

export interface ApiQueryOptions {
  page?: number;
  pageSize?: number;
  /** Genre name to id, read from the database's own list. Empty means no genre filter is applied. */
  genreIds?: Map<string, number>;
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
  set("sort", params.sort ? apiSort(parseSort(params.sort)) : undefined);
  set("genreId", params.genre ? options.genreIds?.get(params.genre) : undefined);
  set("governorateId", options.governorateId);
  set("districtId", options.districtId);
  set("page", options.page);
  query.set("pageSize", String(options.pageSize ?? 60));

  return query.toString();
}

export { CONDITION_IDS, TYPE_IDS, LANGUAGE_IDS };

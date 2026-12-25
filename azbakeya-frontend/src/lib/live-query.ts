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
 * The order name the API is asked for: one name per choice, so the button and the list can never
 * disagree.
 *
 * All eight are sent now, because the API answers all eight. It used to answer only newest,
 * price_asc and price_desc, and this function quietly asked for newest whenever the reader picked
 * page count, publication date or oldest first: the button said one order and the list showed
 * another. That fallback is gone, and a key the API has not heard of is a bug to fix rather than
 * something to paper over.
 *
 * What has not changed is the layer that keeps a reader on the page: an unreadable ?sort= in the
 * address bar is still the default order (see parseSort in lib/browse.ts), never an error.
 */
export function apiSort(choice: SortChoice): string {
  if (choice.key === "recent") return choice.direction === "desc" ? "newest" : "oldest";
  return `${choice.key}_${choice.direction}`;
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

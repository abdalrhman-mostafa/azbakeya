import type {
  BookLanguage,
  Condition,
  ExchangeStatus,
  ListingStatus,
  ListingType,
  SellerType,
} from "@/data/types";
import type { StringId } from "@/lib/i18n/dictionary";

/**
 * The word for a value the API sends, in one place.
 *
 * The site used to build these keys where it rendered them:
 *
 *     tr(`cond.${book.condition}` as StringId)
 *
 * which compiles for any string at all, so a value nobody had written a line for printed the key
 * itself, or the English line on an Arabic page. That shipped three times: a bare lowercase
 * "reserved" on the English book page, an English "sold" in the middle of an Arabic sentence, and
 * the database's "HIDDEN_UNDER_REVIEW" in the admin console.
 *
 * Each map below is keyed by the union the API declares, so adding a value to that union - a new
 * listing status, a new condition - is a build error here until it has a word. There is no
 * fallback on purpose: a fallback is how the raw column reached the page.
 */

export const CONDITION_WORD: Record<Condition, StringId> = {
  New: "cond.New",
  "Like New": "cond.Like New",
  Good: "cond.Good",
  Acceptable: "cond.Acceptable",
};

export const LISTING_TYPE_WORD: Record<ListingType, StringId> = {
  "For Sale": "type.For Sale",
  Exchange: "type.Exchange",
  "Sale or Exchange": "type.Sale or Exchange",
};

export const LISTING_STATUS_WORD: Record<ListingStatus, StringId> = {
  Draft: "status.Draft",
  Active: "status.Active",
  Reserved: "status.Reserved",
  Sold: "status.Sold",
  Expired: "status.Expired",
  Hidden: "status.Hidden",
  Deleted: "status.Deleted",
};

export const SELLER_TYPE_WORD: Record<SellerType, StringId> = {
  Individual: "seller.Individual",
  Bookstore: "seller.Bookstore",
};

export const BOOK_LANGUAGE_WORD: Record<BookLanguage, StringId> = {
  English: "lang.English",
  Arabic: "lang.Arabic",
  French: "lang.French",
  // The API's union has German and neither table has a line for it. The operator picks the word;
  // until then the English table carries the bare name and the guard lists the missing Arabic.
  German: "lang.German",
};

export const EXCHANGE_STATUS_WORD: Record<ExchangeStatus, StringId> = {
  Pending: "xch.status.Pending",
  Accepted: "xch.status.Accepted",
  Rejected: "xch.status.Rejected",
  Cancelled: "xch.status.Cancelled",
  Completed: "xch.status.Completed",
};

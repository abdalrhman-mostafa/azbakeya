export type Condition = "New" | "Like New" | "Good" | "Acceptable";

export type ListingType = "For Sale" | "Exchange" | "Sale or Exchange";

export type SellerType = "Individual" | "Bookstore";

export type ListingStatus =
  | "Draft"
  | "Active"
  | "Reserved"
  | "Sold"
  | "Expired"
  | "Hidden"
  | "Deleted";

/**
 * A genre name, as the database spells it. The list lives in catalog.genres and is read from
 * GET /api/genres rather than hardcoded here, so adding a genre is a migration and nothing else.
 */
export type Genre = string;

export type BookLanguage = "English" | "Arabic" | "French" | "German";

/**
 * The tone of the warm plate a cover is mounted on. It is not decoration: it is
 * derived from the copy's condition in the database (catalog.listings.cover_plate_tone)
 * and travels with the listing, so a New copy sits on a lighter plate than an
 * Acceptable one everywhere it appears.
 */
export type PlateTone = "new" | "like-new" | "good" | "acceptable";

export type ExchangeStatus =
  | "Pending"
  | "Accepted"
  | "Rejected"
  | "Cancelled"
  | "Completed";

export interface Branch {
  id: string;
  name: string;
  governorate: string;
  district: string;
  street: string;
  hours: string;
  phone?: string;
  /**
   * How to reach this branch, in the shop's own words. Empty when the shop has not written one:
   * the page then shows the address and says nothing it cannot back up.
   */
  directions?: string;
}

export interface Seller {
  id: string;
  name: string;
  type: SellerType;
  verified: boolean;
  governorate: string;
  district: string;
  bio: string;
  joinedAt: string;
  whatsapp?: string;
  facebook?: string;
  email?: string;
  phone?: string;
  branches?: Branch[];
  /** The plan a shop is on, shown on its page the way a promoted book says it is promoted. */
  planName?: string | null;
  planEndsAt?: string | null;
  /** The shop's own short address, /s/{slug}. Assigned once and never changed. */
  slug?: string | null;
  /** How many readers follow this shop. Public: the shop's page shows it to anyone. */
  followers?: number;
  /** The seller's own site, canonical. Public: a shop's site is how it advertises itself. */
  websiteUrl?: string | null;
  /** The seller's TikTok profile, canonical. Public, like the site. */
  tiktokUrl?: string | null;
}

/**
 * Why a listing is off the shelf. Three different things set "reserved" and they end differently,
 * so the page is told which one it is looking at: a buyer's hold expires on its own, an accepted
 * exchange waits for the swap, and the seller's own hold waits for the seller.
 */
export interface ListingHold {
  kind: "RESERVATION" | "EXCHANGE" | "SELLER";
  /** The holder's name. Only the seller and the holder are ever given it. */
  buyerName: string | null;
  /** When a buyer's hold lapses. Null for the other two kinds: they have no timer. */
  expiresAt: string | null;
  /** True when the reader is the one holding it. */
  mine: boolean;
}

/** One live hold of the reader's own, as the reserve button and the countdown read it. */
export interface Reservation {
  id: string;
  listingId: string;
  buyerId: string;
  status: string;
  createdAt: string;
  expiresAt: string;
  endedAt: string | null;
}

/**
 * A single second-hand listing. `priceAsEntered` is the seller's own price
 * string and is what every surface displays: Azbakeya never reformats, rounds
 * or marks up a seller's price.
 */
export interface BookListing {
  id: string;
  title: string;
  titleAr?: string;
  author: string;
  authorAr?: string;
  isbn?: string;
  genre: Genre;
  language: BookLanguage;
  condition: Condition;
  listingType: ListingType;
  priceEgp: number | null;
  priceAsEntered: string;
  quantity: number;
  description: string;
  governorate: string;
  district: string;
  listedAt: string;
  sellerId: string;
  sellerType?: SellerType;
  /**
   * The shop's name and its address, printed under the book's title when the seller is a bookshop.
   * Both are null for an individual, who is shown with nothing under the title.
   */
  sellerName?: string | null;
  sellerSlug?: string | null;
  publisher?: string;
  /** The edition as printed on the copy, when the seller gave one. */
  edition?: string | null;
  /** Pages in the copy, when the seller gave them. */
  pageCount?: number | null;
  /** The year this edition was printed, when it is known. */
  publishedYear?: number | null;
  /** The catalogue number: the folio the listing detail prints as "No. 0142". */
  catalogNo?: number | null;
  /** A real cover image (the seller's own photo or the ISBN lookup result). */
  coverUrl?: string | null;
  /** The seller's own photos, in the order they chose. The first one is the cover on the card. */
  photos?: { id: string; url: string }[];
  plateTone: PlateTone;
  favoriteCount: number;
  views: number;
  status: ListingStatus;
  photoCount: number;
  /** True when the seller is a shop on a live plan that puts its books first. */
  promoted?: boolean;
  /** Why it is off the shelf, when it is. Null on a book that is on sale. */
  hold?: ListingHold | null;
}

export interface Conversation {
  id: string;
  /** Null for a direct thread: one that a shop, an admin or a reader started with no book behind it. */
  listingId: string | null;
  sellerId: string;
  /** The other person in the thread: the one a block is aimed at. Absent in the demo data. */
  counterpartId?: string;
  buyerName: string;
  unread: number;
  messages: Message[];
}

export interface Message {
  id: string;
  from: "me" | "them";
  body: string;
  at: string;
  /** Set when this message is a request for several books: the books it names, in order. */
  books?: RequestBook[] | null;
}

/** One book a request names, as the thread shows it: a row that links to the book. */
export interface RequestBook {
  id: string;
  title: string;
  price: string | null;
  url: string;
}

export interface ExchangeProposal {
  id: string;
  direction: "incoming" | "outgoing";
  wantedListingId: string;
  /** The listing the proposal is about, read from the API, so no sample book stands in for it. */
  targetTitle?: string;
  targetAuthor?: string;
  targetCoverUrl?: string | null;
  targetIsbn?: string;
  targetTone?: PlateTone;
  offeredTitle: string;
  offeredAuthor: string;
  cashDifferenceEgp: number | null;
  message: string;
  status: ExchangeStatus;
  createdAt: string;
  counterpartName: string;
}

export type NotificationKind =
  | "message"
  | "reservation"
  | "exchange-received"
  | "exchange-accepted"
  | "listing-status"
  | "listing-expiring";

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  at: string;
  unread: boolean;
  href: string;
  /** The same line in Arabic, written by the API with the notification. Falls back to English. */
  titleAr?: string | null;
  bodyAr?: string | null;
}

export interface Report {
  id: string;
  listingId: string;
  reason: string;
  detail: string;
  reportedBy: string;
  reportedAt: string;
  status: "Open" | "Hidden" | "Restored";
}

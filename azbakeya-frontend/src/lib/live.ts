import { apiGet, API_ORIGIN } from "@/lib/api";
import { apiGetServer } from "@/lib/api-server";
import { workingHoursText } from "@/lib/store-hours";
import type {
  BookListing,
  Condition,
  ListingStatus,
  ListingType,
  PlateTone,
  Seller,
  SellerType,
  BookLanguage,
} from "@/data/types";

/** Raw shapes returned by the API. Kept narrow on purpose: only fields the UI uses. */
export interface ApiListing {
  id: string;
  sellerId: string;
  sellerType: "INDIVIDUAL" | "BOOKSTORE";
  /** A shop's own name and address, for the line under the book's title. Null for an individual. */
  sellerName?: string | null;
  sellerSlug?: string | null;
  title: string;
  authorText: string | null;
  isbn13: string | null;
  language: string;
  genreId: number;
  governorateId: number;
  districtId: number;
  listingType: "SALE" | "EXCHANGE" | "BOTH";
  condition: "NEW" | "LIKE_NEW" | "GOOD" | "ACCEPTABLE";
  description: string | null;
  priceEgp: number | null;
  quantity: number;
  coverUrl: string | null;
  publisher: string | null;
  edition: string | null;
  pageCount: number | null;
  publicationYear: number | null;
  catalogNo: number | null;
  /** Derived from the condition by the database, so every surface agrees on the plate tone. */
  coverPlateTone: string | null;
  /** The database's spelling, as ListingEnums.cs declares it. Not the word the site shows. */
  status: "DRAFT" | "ACTIVE" | "RESERVED" | "SOLD" | "EXCHANGED" | "HIDDEN_UNDER_REVIEW" | "EXPIRED";
  createdAt: string;
  photos: { id: string; imageUrl: string; sortOrder: number }[];
  /** Derived by the API from the seller's live plan, not stored on the listing. */
  promoted?: boolean;
  /** Counted by the API from the favourite and view rows, not stored on the listing. */
  favoriteCount: number;
  viewCount: number;
  /** Why it is off the shelf, when it is: a buyer's hold, an accepted exchange, or the seller's. */
  hold?: {
    kind: string;
    buyerName: string | null;
    expiresAt: string | null;
    mine: boolean;
  } | null;
}

interface PagedResponse<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

const CONDITIONS: Record<ApiListing["condition"], Condition> = {
  NEW: "New",
  LIKE_NEW: "Like New",
  GOOD: "Good",
  ACCEPTABLE: "Acceptable",
};

const TYPES: Record<ApiListing["listingType"], ListingType> = {
  SALE: "For Sale",
  EXCHANGE: "Exchange",
  BOTH: "Sale or Exchange",
};

/** Every seller type the API declares, translated once. No default: a third type is a type error. */
const SELLER_TYPES: Record<ApiListing["sellerType"], SellerType> = {
  INDIVIDUAL: "Individual",
  BOOKSTORE: "Bookstore",
};

const LANGUAGES: Record<string, BookLanguage> = {
  ar: "Arabic",
  en: "English",
  fr: "French",
  de: "German",
  other: "English",
};

const STATUSES: Record<ApiListing["status"], ListingStatus> = {
  DRAFT: "Draft",
  ACTIVE: "Active",
  RESERVED: "Reserved",
  SOLD: "Sold",
  EXCHANGED: "Sold",
  HIDDEN_UNDER_REVIEW: "Hidden",
  EXPIRED: "Expired",
};

const PLATE_TONES: Record<string, PlateTone> = {
  new: "new",
  "like-new": "like-new",
  good: "good",
  acceptable: "acceptable",
};

/** The same rule the database applies, kept as the fallback for a listing that predates it. */
const TONE_FROM_CONDITION: Record<ApiListing["condition"], PlateTone> = {
  NEW: "new",
  LIKE_NEW: "like-new",
  GOOD: "good",
  ACCEPTABLE: "acceptable",
};

/** The plate tone of a listing: the database's own field, then the condition rule behind it. */
export function plateToneOf(listing: ApiListing): PlateTone {
  return PLATE_TONES[listing.coverPlateTone ?? ""] ?? TONE_FROM_CONDITION[listing.condition];
}

/**
 * The small reference lists every listing render needs: governorate and district names, and the
 * genre list, which is the database's own (catalog.genres) rather than a copy kept here.
 */
export interface ReferenceData {
  governorates: Map<number, string>;
  districts: Map<number, string>;
  genres: Map<number, string>;
}

export interface ApiGenre {
  id: number;
  slug: string;
  nameEn: string;
  nameAr: string;
  /** Editorial order of the taxonomy, 1 first. The API returns the list already sorted by it. */
  importanceRank: number;
}

/** The whole genre taxonomy, in the editorial order the database keeps it in. */
export async function liveGenres(): Promise<ApiGenre[]> {
  const body = await apiGet<{ items: ApiGenre[] }>("/api/genres");
  return body?.items ?? [];
}

/** Active listings per genre, for the index strip and the filter counts. */
export async function liveGenreCounts(): Promise<Map<number, number>> {
  const body = await apiGet<{ items: { genreId: number; count: number }[] }>(
    "/api/listings/genre-counts",
  );
  return new Map((body?.items ?? []).map((item) => [item.genreId, item.count]));
}

/**
 * The governorates that have something on sale right now.
 *
 * The area filter offered all 27 governorates, most of them empty, so picking one almost always
 * landed on "no books match these filters". The API counts listings by genre but not by place, and
 * a place count is the catalogue's own fact, so it is read from the listings themselves: pages of
 * 60 until the total is covered.
 *
 * A catalogue larger than a few pages falls back to `null`, and the caller then offers every
 * governorate: the old behaviour, which is better than hiding a governorate on a guess. The same
 * `null` covers an API that did not answer.
 */
const STOCKED_PAGE_SIZE = 60;
const STOCKED_MAX_PAGES = 5;

export async function liveStockedGovernorates(): Promise<Set<number> | null> {
  const stocked = new Set<number>();
  const first = await apiGet<PagedResponse<ApiListing>>(
    `/api/listings?pageSize=${STOCKED_PAGE_SIZE}&page=1`,
  );
  if (!first) return null;
  // An answer that is not a paged list is treated as no answer: the caller already knows what to do
  // with null, and a page must not fail because the API said something unexpected.
  for (const item of first.items ?? []) stocked.add(item.governorateId);

  const pages = Math.ceil((first.total ?? 0) / STOCKED_PAGE_SIZE);
  if (pages > STOCKED_MAX_PAGES) return null;

  for (let page = 2; page <= pages; page += 1) {
    const next = await apiGet<PagedResponse<ApiListing>>(
      `/api/listings?pageSize=${STOCKED_PAGE_SIZE}&page=${page}`,
    );
    if (!next) return null;
    for (const item of next.items ?? []) stocked.add(item.governorateId);
  }
  return stocked;
}

/** One call each, so a listing's numeric ids become the names the UI already renders. */
export async function referenceData(): Promise<ReferenceData> {
  const [governorates, districts, genres] = await Promise.all([
    apiGet<{ items: { id: number; nameEn: string }[] }>("/api/locations/governorates"),
    apiGet<{ items: { id: number; nameEn: string }[] }>("/api/locations/districts"),
    apiGet<{ items: ApiGenre[] }>("/api/genres"),
  ]);

  return {
    governorates: new Map((governorates?.items ?? []).map((g) => [g.id, g.nameEn])),
    districts: new Map((districts?.items ?? []).map((d) => [d.id, d.nameEn])),
    genres: new Map((genres?.items ?? []).map((g) => [g.id, g.nameEn])),
  };
}

export function toBookListing(listing: ApiListing, names: ReferenceData): BookListing {
  const price = listing.priceEgp;
  return {
    id: listing.id,
    title: listing.title,
    author: listing.authorText ?? "",
    isbn: listing.isbn13 ?? undefined,
    genre: names.genres.get(listing.genreId) ?? "Other",
    language: LANGUAGES[listing.language] ?? "English",
    condition: CONDITIONS[listing.condition],
    listingType: TYPES[listing.listingType],
    priceEgp: price,
    // The seller's own number, shown exactly as stored: no rounding, no markup.
    priceAsEntered: price === null ? "" : String(price).replace(/\.00$/, ""),
    quantity: listing.quantity,
    description: listing.description ?? "",
    governorate: names.governorates.get(listing.governorateId) ?? "",
    district: names.districts.get(listing.districtId) ?? "",
    listedAt: listing.createdAt.slice(0, 10),
    sellerId: listing.sellerId,
    sellerType: SELLER_TYPES[listing.sellerType],
    sellerName: listing.sellerName ?? null,
    sellerSlug: listing.sellerSlug ?? null,
    publisher: listing.publisher ?? undefined,
    edition: listing.edition ?? null,
    pageCount: listing.pageCount ?? null,
    publishedYear: listing.publicationYear ?? null,
    catalogNo: listing.catalogNo ?? null,
    coverUrl: listing.coverUrl ?? null,
    // The photos the seller uploaded, in their order. Kept as URLs: the gallery shows them as they
    // were taken, and the plates are only what a listing with no photos falls back to.
    photos: (listing.photos ?? [])
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((photo) => ({ id: photo.id, url: photo.imageUrl })),
    plateTone: plateToneOf(listing),
    // The API counts these from the rows that record them. They used to be hardcoded to zero here,
    // which is why a listing could be loved and opened and still read 0 - 0 on every page.
    favoriteCount: listing.favoriteCount ?? 0,
    views: listing.viewCount ?? 0,
    promoted: listing.promoted === true,
    status: STATUSES[listing.status],
    photoCount: listing.photos?.length ?? (listing.coverUrl ? 1 : 0),
    hold: listing.hold
      ? {
          kind:
            listing.hold.kind === "RESERVATION" || listing.hold.kind === "EXCHANGE"
              ? listing.hold.kind
              : "SELLER",
          buyerName: listing.hold.buyerName ?? null,
          expiresAt: listing.hold.expiresAt ?? null,
          mine: listing.hold.mine === true,
        }
      : null,
  };
}

export interface LiveListingsResult {
  listings: BookListing[];
  total: number;
  reachable: boolean;
}

/** Public catalogue search. Returns an empty result and `reachable: false` when the API is down. */
export async function liveListings(query: string): Promise<LiveListingsResult> {
  const [page, names] = await Promise.all([
    apiGet<PagedResponse<ApiListing>>(`/api/listings?${query}`),
    referenceData(),
  ]);

  if (!page) return { listings: [], total: 0, reachable: false };
  return {
    listings: (page.items ?? []).map((item) => toBookListing(item, names)),
    total: page.total,
    reachable: true,
  };
}

/**
 * One listing, as the person asking sees it.
 *
 * `viewer` forwards the visitor's cookies, and a listing's hold depends on who is looking: the
 * holder has to learn that the hold is theirs and the seller has to learn who took it, and the API
 * only answers that for a request that carries the session. Without it every reader is a stranger
 * and the page prints a stranger's hold, which is what a page rendered for the holder used to do.
 */
export async function liveListing(id: string, viewer = false): Promise<BookListing | null> {
  const [detail, names] = await Promise.all([
    viewer
      ? apiGetServer<{ listing: ApiListing }>(`/api/listings/${id}`)
      : apiGet<{ listing: ApiListing }>(`/api/listings/${id}`),
    referenceData(),
  ]);
  if (!detail) return null;
  return toBookListing(detail.listing, names);
}

/** District and governorate names, so a branch address reads as a place and not as an id. */
async function branchPlaces(): Promise<{
  districts: Map<number, { name: string; governorateId: number }>;
  governorates: Map<number, string>;
}> {
  const [governorates, districts] = await Promise.all([
    apiGet<{ items: { id: number; nameEn: string }[] }>("/api/locations/governorates"),
    apiGet<{ items: { id: number; nameEn: string; governorateId: number }[] }>("/api/locations/districts"),
  ]);

  return {
    districts: new Map(
      (districts?.items ?? []).map((item) => [
        item.id,
        { name: item.nameEn, governorateId: item.governorateId },
      ]),
    ),
    governorates: new Map((governorates?.items ?? []).map((item) => [item.id, item.nameEn])),
  };
}

/**
 * The store behind a short address, /s/{slug}. The slug resolves to the account, and everything the
 * page shows comes from the same reader the id route uses, so the two addresses cannot drift.
 */
export async function liveSellerBySlug(slug: string): Promise<Seller | null> {
  const store = await apiGet<{ userId: string; slug?: string | null }>(
    `/api/bookstores/by-slug/${encodeURIComponent(slug)}`,
  );
  if (!store?.userId) return null;
  return liveSeller(store.userId);
}

export async function liveSeller(id: string): Promise<Seller | null> {
  // One call answers the whole seller card: the display name (store name or person), the store bio
  // and its branches. Contact details are deliberately absent: they come from
  // GET /api/contact/sellers/{id}, which needs a session, so nothing here can leak a number to a
  // signed-out visitor.
  const [profile, store] = await Promise.all([
    apiGet<{
      id: string;
      displayName: string;
      accountType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN";
      verified: boolean;
      bio: string | null;
      districtId: number | null;
      createdAt: string;
      storeName: string | null;
      websiteUrl?: string | null;
      tiktokUrl?: string | null;
    }>(`/api/users/${id}/public`),
    apiGet<{
      userId: string;
      storeName: string;
      bio: string | null;
      verified: boolean;
      activeListings: number;
      planName?: string | null;
      planEndsAt?: string | null;
      slug?: string | null;
      followerCount?: number;
      branches: {
        id: string;
        label: string | null;
        streetAddress: string;
        districtId: number | null;
        workingHours: string | null;
        directions: string | null;
      }[];
    }>(`/api/bookstores/${id}`),
  ]);

  if (!profile) {
    // There is no such account. A placeholder here would put a made-up seller and their stock on
    // the page, so the caller gets nothing and the page answers 404.
    return null;
  }

  // A branch carries a district id and its hours as jsonb; the public card shows the names and
  // the hours a store actually saved, not an empty line. The account's own district is resolved
  // the same way, so the card never shows a blank place or a guessed city.
  const branches = store?.branches ?? [];
  const places = profile.districtId !== null || branches.some((branch) => branch.districtId !== null)
    ? await branchPlaces()
    : null;
  const ownDistrict = profile.districtId === null ? undefined : places?.districts.get(profile.districtId);

  return {
    id: profile.id,
    name: profile.storeName ?? profile.displayName,
    type: profile.accountType === "BOOKSTORE" ? "Bookstore" : "Individual",
    verified: profile.verified,
    governorate:
      ownDistrict === undefined ? "" : (places?.governorates.get(ownDistrict.governorateId) ?? ""),
    district: ownDistrict?.name ?? "",
    // A shop's description is the shop's own, not the account's: they are different fields and
    // the shop one is what the owner wrote on the store profile.
    bio: (store?.bio ?? profile.bio) ?? "",
    joinedAt: profile.createdAt ? profile.createdAt.slice(0, 10) : "",
    // Only a shop has a plan; a person's page never shows one.
    planName: store?.planName ?? null,
    planEndsAt: store?.planEndsAt ?? null,
    slug: store?.slug ?? null,
    // The follower count is public, like the stock count beside it. Whether *this* reader follows
    // the shop is not known here: the storefront page is server-rendered for everyone, and the
    // button asks the API as the reader once the page is in the browser.
    followers: store?.followerCount ?? 0,
    // The seller's own places online, from the account itself: a shop's site and its TikTok are
    // public the same way its address is.
    websiteUrl: profile.websiteUrl ?? null,
    tiktokUrl: profile.tiktokUrl ?? null,
    branches: branches.map((branch) => {
      const district = branch.districtId === null ? undefined : places?.districts.get(branch.districtId);
      return {
        id: branch.id,
        // No label is not a missing name: it is a branch nobody named, and the page shows its own
        // word for that in the reader's language. Inventing "Branch" here froze English into every
        // Arabic store page.
        name: branch.label ?? "",
        governorate:
          district === undefined ? "" : (places?.governorates.get(district.governorateId) ?? ""),
        district: district?.name ?? "",
        street: branch.streetAddress,
        hours: workingHoursText(branch.workingHours),
        // A note the shop wrote, passed through as written. Null becomes an empty string, which is
        // the page's signal to print the address alone rather than an empty heading.
        directions: branch.directions?.trim() ?? "",
      };
    }),
  };
}

/* ------------------------------------------------------------------ *
 * Everything below is for the signed-in pages. Each function returns
 * the shape the existing component already expects.
 * ------------------------------------------------------------------ */

export interface ApiConversation {
  id: string;
  listingId: string;
  listingTitle: string;
  counterpartId: string;
  counterpartName: string | null;
  unread: number;
  lastMessageAt: string;
}

export interface ApiMessage {
  id: string;
  conversationId: string;
  senderId: string;
  body: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface ApiNotification {
  id: string;
  type: string;
  titleEn: string;
  titleAr: string;
  bodyEn: string;
  bodyAr: string;
  entityType: string | null;
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface ApiProposal {
  id: string;
  conversationId: string;
  parentProposalId: string | null;
  proposerId: string;
  receiverId: string;
  targetListingId: string;
  cashDifferenceEgp: number;
  status: string;
  createdAt: string;
  expiresAt: string | null;
  completedAt: string | null;
  offeredListingIds: string[];
}

export async function liveConversations(): Promise<ApiConversation[]> {
  const body = await apiGet<{ items: ApiConversation[] }>("/api/chat/conversations");
  return body?.items ?? [];
}

export async function liveMessages(conversationId: string): Promise<ApiMessage[]> {
  const body = await apiGet<{ items: ApiMessage[] }>(`/api/chat/conversations/${conversationId}/messages`);
  return body?.items ?? [];
}

export async function liveNotifications(): Promise<{ items: ApiNotification[]; unread: number }> {
  const body = await apiGet<{ items: ApiNotification[]; unread: number }>("/api/notifications?pageSize=50");
  return { items: body?.items ?? [], unread: body?.unread ?? 0 };
}

export async function liveProposals(): Promise<ApiProposal[]> {
  const { apiGetServer } = await import("@/lib/api-server");
  const body = await apiGetServer<{ items: ApiProposal[] }>("/api/exchange/proposals");
  return body?.items ?? [];
}

/** The window a shop's stock is shown in: four rows of four on a desktop, two columns on a phone. */
export const STORE_PAGE_SIZE = 24;

export interface SellerStock {
  listings: BookListing[];
  /** Everything the shop has, not only this window, so the page can say the real number. */
  total: number;
  page: number;
  totalPages: number;
}

/** One page of a seller's public catalogue. */
/** How much the shop holds, regardless of any search: one row, no page of books. */
export async function liveSellerStockTotal(sellerId: string): Promise<number> {
  const body = await apiGet<PagedResponse<ApiListing>>(`/api/listings?sellerId=${sellerId}&pageSize=1&page=1`);
  return body?.total ?? 0;
}

export async function liveListingsBySeller(sellerId: string, page = 1, query?: string): Promise<SellerStock> {
  const wanted = Math.max(1, Math.floor(page) || 1);
  // The same `q` the site-wide search sends, narrowed to one seller: the API already matches a title
  // and an author the same way for both, so the shop's box has no rule of its own to keep in step.
  const words = (query ?? "").trim();
  const narrowed = words ? `&q=${encodeURIComponent(words)}` : "";
  const at = (which: number) =>
    `/api/listings?sellerId=${sellerId}&pageSize=${STORE_PAGE_SIZE}&page=${which}${narrowed}`;
  let body = await apiGet<PagedResponse<ApiListing>>(at(wanted));
  if (!body) return { listings: [], total: 0, page: wanted, totalPages: 1 };

  // `?page=9` on a three-page shop is the last page, not an empty grid that calls itself page nine.
  const totalPages = Math.max(1, body.totalPages);
  if (wanted > totalPages) {
    const last = await apiGet<PagedResponse<ApiListing>>(at(totalPages));
    if (last) body = last;
  }

  const names = await referenceData();
  return {
    listings: (body.items ?? []).map((item) => toBookListing(item, names)),
    total: body.total,
    page: body.page,
    totalPages: Math.max(1, body.totalPages),
  };
}

export async function liveFavoriteIds(): Promise<string[]> {
  const body = await apiGet<{ items: { id: string }[] }>("/api/favorites?pageSize=60");
  return (body?.items ?? []).map((item) => item.id);
}

export async function liveFavoriteBooks(): Promise<BookListing[]> {
  const { apiGetServer } = await import("@/lib/api-server");
  const page = await apiGetServer<PagedResponse<ApiListing>>("/api/favorites?pageSize=60");
  if (!page) return [];
  const names = await referenceData();
  return (page.items ?? []).map((item) => toBookListing(item, names));
}

/**
 * What the seller's own listings have done. One call for the whole store, because the dashboard
 * shows a total per store and a number per listing and both come from the same rows.
 */
export interface SellerNumbers {
  views: number;
  contacts: number;
  byListing: Record<string, { views: number; contacts: number }>;
}

export async function liveMyNumbers(): Promise<SellerNumbers> {
  const { apiGetServer } = await import("@/lib/api-server");
  const data = await apiGetServer<{
    views: number;
    contacts: number;
    listings: { id: string; title: string; views: number; contacts: number }[];
  }>("/api/listings/mine/numbers");
  const byListing: Record<string, { views: number; contacts: number }> = {};
  for (const item of data?.listings ?? []) {
    byListing[item.id] = { views: item.views, contacts: item.contacts };
  }
  return { views: data?.views ?? 0, contacts: data?.contacts ?? 0, byListing };
}

export async function liveMyListings(): Promise<BookListing[]> {
  const { apiGetServer } = await import("@/lib/api-server");
  const page = await apiGetServer<PagedResponse<ApiListing>>("/api/listings/mine?pageSize=60");
  if (!page) return [];
  const names = await referenceData();
  return (page.items ?? []).map((item) => toBookListing(item, names));
}

/** The API has no batch read, so a favourite list is resolved one listing at a time. */
export async function liveListingsByIds(ids: string[]): Promise<BookListing[]> {
  if (ids.length === 0) return [];
  const names = await referenceData();
  const results = await Promise.all(
    ids.map(async (id) => {
      const detail = await apiGet<{ listing: ApiListing }>(`/api/listings/${id}`);
      return detail ? toBookListing(detail.listing, names) : null;
    }),
  );
  return results.filter((item): item is BookListing => item !== null);
}

/** Server-side only: forwards the visitor's cookies so the API can say who is signed in. */
export async function liveMe(): Promise<{ id: string; fullName: string } | null> {
  const { cookies } = await import("next/headers");
  const cookieHeader = (await cookies()).toString();
  if (!cookieHeader) return null;

  try {
    const response = await fetch(`${API_ORIGIN}/api/auth/me`, {
      headers: { cookie: cookieHeader, Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { user: { id: string; fullName: string } };
    return { id: body.user.id, fullName: body.user.fullName };
  } catch {
    return null;
  }
}

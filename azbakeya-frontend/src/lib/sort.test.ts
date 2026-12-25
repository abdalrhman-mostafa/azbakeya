import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_SORT,
  SORT_FIELDS,
  parseSort,
  sortListings,
  sortParam,
  sortStateId,
  thinGroupStart,
} from "./browse.ts";
import type { BookListing } from "../data/types.ts";

test("an absent or unreadable sort is the default order, not an error", () => {
  assert.deepEqual(parseSort(undefined), DEFAULT_SORT);
  assert.deepEqual(parseSort(""), DEFAULT_SORT);
  assert.deepEqual(parseSort("cheapest-first"), DEFAULT_SORT);
  assert.deepEqual(DEFAULT_SORT, { key: "recent", direction: "desc" });
});

test("the value the site has always used still means newest first", () => {
  assert.deepEqual(parseSort("recent"), { key: "recent", direction: "desc" });
});

test("every key and direction survives a round trip through the address bar", () => {
  for (const field of SORT_FIELDS) {
    for (const direction of ["asc", "desc"] as const) {
      const choice = { key: field.key, direction };
      const value = sortParam(choice);
      // the default order carries no parameter, so there is nothing to read back
      if (value === undefined) {
        assert.deepEqual(choice, DEFAULT_SORT);
        continue;
      }
      assert.deepEqual(parseSort(value), choice, `${field.key} ${direction}`);
    }
  }
});

test("the button says the order in force, and never a bare key", () => {
  assert.equal(sortStateId({ key: "price", direction: "asc" }), "sort.priceAsc");
  assert.equal(sortStateId({ key: "price", direction: "desc" }), "sort.priceDesc");
  assert.equal(sortStateId({ key: "recent", direction: "desc" }), "sort.recent");
  assert.equal(sortStateId({ key: "recent", direction: "asc" }), "sort.oldest");
});

function listing(overrides: Partial<BookListing>): BookListing {
  return {
    id: overrides.id ?? "id",
    title: "كتاب",
    author: "مؤلف",
    genre: "رواية",
    language: "Arabic",
    condition: "Good",
    listingType: "For Sale",
    priceEgp: 100,
    priceAsEntered: "100",
    quantity: 1,
    description: "",
    governorate: "القاهرة",
    district: "مدينة نصر",
    listedAt: "2026-01-01T00:00:00Z",
    sellerId: "seller",
    plateTone: "good",
    favoriteCount: 0,
    views: 0,
    status: "Active",
    photoCount: 0,
    ...overrides,
  } as BookListing;
}

test("a book with no number for the key sits last in both directions", () => {
  const cheap = listing({ id: "cheap", priceEgp: 50 });
  const noPrice = listing({ id: "exchange", priceEgp: null, listingType: "Exchange" });
  const dear = listing({ id: "dear", priceEgp: 900 });

  assert.deepEqual(
    sortListings([noPrice, dear, cheap], "price-asc").map((book) => book.id),
    ["cheap", "dear", "exchange"],
  );
  assert.deepEqual(
    sortListings([noPrice, cheap, dear], "price-desc").map((book) => book.id),
    ["dear", "cheap", "exchange"],
  );
});

test("page count orders both ways, and a listing without one stays at the end", () => {
  const thin = listing({ id: "thin", pageCount: null });
  const short = listing({ id: "short", pageCount: 120 });
  const long = listing({ id: "long", pageCount: 640 });

  assert.deepEqual(
    sortListings([long, thin, short], "pages-asc").map((book) => book.id),
    ["short", "long", "thin"],
  );
  assert.deepEqual(
    sortListings([thin, short, long], "pages-desc").map((book) => book.id),
    ["long", "short", "thin"],
  );
});

test("the line between complete and thin is drawn only where both groups are on the page", () => {
  const complete = { complete: true };
  const thin = { complete: false };

  // both groups: the line goes where the first thin one starts
  assert.equal(thinGroupStart([complete, complete, thin, thin]), 2);
  // nothing but complete listings: no line
  assert.equal(thinGroupStart([complete, complete]), -1);
  // a last page of nothing but thin ones: no line either, there is nothing above it
  assert.equal(thinGroupStart([thin, thin]), -1);
  // one thin one, then complete ones: the API never returns that, and the line stays off
  assert.equal(thinGroupStart([thin, complete]), -1);
  // an empty page has nothing to divide
  assert.equal(thinGroupStart([]), -1);
});

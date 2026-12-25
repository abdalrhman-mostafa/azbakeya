import assert from "node:assert/strict";
import { test } from "node:test";
import { apiSort, toApiQuery } from "./live-query.ts";
import { parseSort } from "./browse.ts";

// The page's filter state only reaches the API through this module, so these two assertions are the
// contract between the address bar and what the query actually asks for.

test("the address bar's order becomes the order the API applies", () => {
  assert.equal(apiSort(parseSort("price-asc")), "price_asc");
  assert.equal(apiSort(parseSort("pages-desc")), "pages_desc");
  assert.equal(apiSort(parseSort(undefined)), "newest");
});

test("every filter the page holds reaches the query string", () => {
  const query = new URLSearchParams(
    toApiQuery({
      q: "ديستوبيا",
      condition: "Good",
      listingType: "Exchange",
      min: "50",
      max: "200",
      sort: "price-asc",
    }),
  );

  assert.equal(query.get("q"), "ديستوبيا");
  assert.equal(query.get("condition"), "GOOD");
  assert.equal(query.get("listingType"), "EXCHANGE");
  assert.equal(query.get("minPrice"), "50");
  assert.equal(query.get("maxPrice"), "200");
  assert.equal(query.get("sort"), "price_asc");
  assert.equal(query.get("pageSize"), "60");
});

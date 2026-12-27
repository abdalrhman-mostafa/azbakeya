// The gate decides whether a visit reaches GA4, and every case below is one that changes his numbers:
// a preview counted as a reader, an admin page counted at all, a verification journey counted as a
// visit, or the English pages losing their prefix and landing on top of the Arabic ones.
import assert from "node:assert/strict";
import { test } from "node:test";

import { countsPageView, pageViewFields } from "./analytics.ts";

const reader = { hostname: "azbakeya.com", webdriver: false };

test("a reader on the real domain is counted, in both languages", () => {
  for (const pathname of ["/", "/browse", "/books/123", "/en", "/en/browse", "/en/books/123"]) {
    assert.equal(countsPageView({ ...reader, pathname }), true, `${pathname} should be counted`);
  }
});

test("a preview, a local build or an automated browser is not counted", () => {
  assert.equal(countsPageView({ ...reader, hostname: "localhost", pathname: "/" }), false);
  assert.equal(countsPageView({ ...reader, hostname: "preview.azbakeya.com", pathname: "/" }), false);
  assert.equal(countsPageView({ ...reader, hostname: "www.azbakeya.com", pathname: "/" }), false);
  assert.equal(countsPageView({ ...reader, webdriver: true, pathname: "/" }), false);
});

test("the admin surface stays uncounted", () => {
  for (const pathname of ["/admin", "/admin/users", "/admin/listings/42"]) {
    assert.equal(countsPageView({ ...reader, pathname }), false, `${pathname} should not be counted`);
  }
});

test("a page view keeps the language prefix and the query, and the whole address as its location", () => {
  assert.deepEqual(
    pageViewFields({
      pathname: "/en/browse",
      search: "?q=نجيب&page=2",
      href: "https://azbakeya.com/en/browse?q=نجيب&page=2",
      title: "Browse · Azbakeya",
    }),
    {
      page_location: "https://azbakeya.com/en/browse?q=نجيب&page=2",
      page_path: "/en/browse?q=نجيب&page=2",
      page_title: "Browse · Azbakeya",
    },
  );
  assert.equal(
    pageViewFields({ pathname: "/", search: "", href: "https://azbakeya.com/", title: "Azbakeya" })
      .page_path,
    "/",
  );
});

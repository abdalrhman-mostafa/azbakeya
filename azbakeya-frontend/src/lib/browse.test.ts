// The resolver is the only thing that decides what a filter means, so it is the only place a
// filter can be wrong. Each case below is one that reached a reader: a slug that filtered nothing
// under a chip that claimed it did, and a price that was not a number emptying the catalogue.
import assert from "node:assert/strict";
import { test } from "node:test";

import { resolveBrowseParams } from "./browse.ts";

const refs = {
  genres: [
    { slug: "fiction", nameEn: "Fiction", nameAr: "روايات" },
    { slug: "history", nameEn: "History", nameAr: "تاريخ" },
  ],
  governorates: [{ name: "Cairo" }, { name: "Giza" }],
};

test("the genre slug, the English name and the Arabic name all resolve to the one genre", () => {
  for (const value of ["fiction", "Fiction", "FICTION", "روايات"]) {
    const { params, dropped } = resolveBrowseParams({ genre: value }, refs);
    assert.equal(params.genre, "Fiction", `${value} should resolve to Fiction`);
    assert.deepEqual(dropped, []);
  }
});

test("a genre nobody has heard of is dropped and reported, not passed on", () => {
  const { params, dropped } = resolveBrowseParams({ genre: "doesnotexist" }, refs);
  assert.equal(params.genre, undefined);
  assert.deepEqual(dropped, [{ key: "genre", value: "doesnotexist" }]);
});

test("a condition, a language and a place match in any case, and an unknown one is dropped", () => {
  const good = resolveBrowseParams(
    { condition: "like new", language: "arabic", governorate: "cairo" },
    refs,
  );
  assert.equal(good.params.condition, "Like New");
  assert.equal(good.params.language, "Arabic");
  assert.equal(good.params.governorate, "Cairo");
  assert.deepEqual(good.dropped, []);

  const bad = resolveBrowseParams({ condition: "Broken", language: "Klingon", governorate: "Atlantis" }, refs);
  assert.equal(bad.params.condition, undefined);
  assert.equal(bad.params.language, undefined);
  assert.equal(bad.params.governorate, undefined);
  assert.deepEqual(bad.dropped.map((d) => d.key).sort(), ["condition", "governorate", "language"]);
});

test("a price that is not a number never reaches the API", () => {
  const { params, dropped } = resolveBrowseParams({ min: "abc", max: "-1" }, refs);
  assert.equal(params.min, undefined);
  assert.equal(params.max, undefined);
  assert.deepEqual(dropped.map((d) => d.key).sort(), ["max", "min"]);

  const ok = resolveBrowseParams({ min: "100", max: " 250 " }, refs);
  assert.equal(ok.params.min, "100");
  assert.equal(ok.params.max, "250");
});

test("a page that is not a page number is dropped, so the catalogue shows page one", () => {
  assert.equal(resolveBrowseParams({ page: "99999" }, refs).params.page, "99999");
  assert.equal(resolveBrowseParams({ page: "0" }, refs).params.page, undefined);
  assert.equal(resolveBrowseParams({ page: "-2" }, refs).params.page, undefined);
  assert.equal(resolveBrowseParams({ page: "abc" }, refs).params.page, undefined);
});

// Sort is not the resolver's job any more: the sort control parses its own value and an unreadable
// one is the default order, never an error page (parseSort in this file). The resolver leaves it
// alone so the two cannot disagree about what a value means.
test("the resolver leaves sort to the sort control", () => {
  assert.equal(resolveBrowseParams({ sort: "nonsense" }, refs).params.sort, "nonsense");
  assert.equal(resolveBrowseParams({ sort: "price-asc" }, refs).params.sort, "price-asc");
  assert.deepEqual(resolveBrowseParams({ sort: "nonsense" }, refs).dropped, []);
});

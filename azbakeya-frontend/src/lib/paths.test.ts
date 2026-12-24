import assert from "node:assert/strict";
import { test } from "node:test";
import { joinPath, localePrefix } from "./paths.ts";

test("the prefix follows the language: Arabic bare, English under /en", () => {
  assert.equal(localePrefix("ar"), "");
  assert.equal(localePrefix("en"), "/en");
});

test("a book link is one slash, whichever language and whichever base is handed in", () => {
  assert.equal(joinPath(localePrefix("ar"), "/books/01a29869"), "/books/01a29869");
  assert.equal(joinPath(localePrefix("en"), "/books/01a29869"), "/en/books/01a29869");
  // The shapes that produced "//books/..." and sent a phone to a host called "books".
  for (const base of ["", "/", "//", "/en", "/en/", "/en//"]) {
    for (const path of ["/books/01a29869", "/browse", "/browse?genre=Fiction", "/"]) {
      const href = joinPath(base, path);
      assert.ok(!href.startsWith("//"), `${base} + ${path} produced ${href}`);
      assert.ok(href.startsWith("/"), `${base} + ${path} produced ${href}`);
    }
  }
});

test("the homepage's own links keep their single slash", () => {
  assert.equal(joinPath(localePrefix("ar"), "/"), "/");
  assert.equal(joinPath(localePrefix("en"), "/"), "/en/");
  assert.equal(joinPath(localePrefix("ar"), "/browse?genre=Fiction"), "/browse?genre=Fiction");
  assert.equal(joinPath(localePrefix("en"), "/browse?genre=Fiction"), "/en/browse?genre=Fiction");
});

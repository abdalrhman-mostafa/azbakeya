import test from "node:test";
import assert from "node:assert/strict";
import { authorMatches, firstCover, isbnCacheKey, normaliseTitle, sizeOf, titleCacheKey, titleMatches, titleWords } from "./covers.ts";

/**
 * The title matcher is the only thing standing between a listing and someone else's cover, so it is
 * tested against the two ways it can go wrong: a search hit for a neighbouring book (a study guide,
 * a different title that starts the same) and a hit for the same book under a different spelling.
 */

test("a shorter title contained in the longer one is the same book", () => {
  assert.equal(titleMatches("Sapiens: A Brief History of Humankind", "Sapiens"), true);
  assert.equal(titleMatches("The Body Keeps the Score", "The Body Keeps the Score: Brain, Mind, and Body"), true);
  assert.equal(titleMatches("The Catcher in the Rye", "The catcher in the rye"), true);
});

test("a study guide or summary is never the book", () => {
  assert.equal(titleMatches("The Body Keeps the Score", "Workbook for the Body Keeps the Score"), false);
  assert.equal(titleMatches("Sapiens", "Summary of Sapiens by Yuval Noah Harari"), false);
  assert.equal(titleMatches("1984", "1984 SparkNotes Literature Guide"), false);
});

test("a one-word title match only counts when it is the title's own first word", () => {
  assert.equal(titleMatches("Animal Farm", "Animal"), false);
  assert.equal(titleMatches("Animal Farm", "Animal Farm"), true);
});

test("a different title in another language is not a match", () => {
  assert.equal(titleMatches("Palace Walk", "بين القصرين"), false);
});

test("Arabic titles match through their Latin co-title and ignore diacritics", () => {
  assert.equal(titleMatches("يوتوبيا", "Utopia يوتوبيا"), true);
  assert.equal(normaliseTitle("عَزازيل"), "عزازيل");
  assert.equal(normaliseTitle("Crème Brûlée"), "creme brulee");
  assert.deepEqual(titleWords("The Lord of the Rings"), ["lord", "rings"]);
});

test("an author matches on any shared name word, and a missing author never matches", () => {
  assert.equal(authorMatches("J. D. Salinger", "J. D. Salinger"), true);
  assert.equal(authorMatches("Salinger", "J.D. Salinger"), true);
  assert.equal(authorMatches("أحلام مستغانمي", "Ahlam Mosteghanemi"), false);
  // A listing with no author is not a match for anything: a title alone resolves to the wrong book.
  assert.equal(authorMatches(null, "Anyone"), false);
  assert.equal(authorMatches("  ", "Anyone"), false);
  assert.equal(authorMatches("Salinger", null), false);
});

test("a title alone cannot carry a listing to someone else's edition", () => {
  // Measured against Open Library: "The Alchemist" with no author resolves to an omnibus of three
  // Coelho novels. The title matches and there is no author to hold it, so the chain must refuse it.
  assert.equal(titleMatches("The Alchemist", "The Alchemist - The Pilgrimage - By the River Piedra I Sat Down and Wept"), true);
  assert.equal(authorMatches(null, "Paulo Coelho"), false);
  // With the author given, the same title still has to be the same author.
  assert.equal(authorMatches("Paulo Coelho", "Paulo Coelho"), true);
  assert.equal(authorMatches("Paulo Coelho", "Ben Jonson"), false);
});

/**
 * What a chain of sources may conclude. The difference between "no cover" and "could not ask" is
 * the difference between an answer the site may remember for an hour and one it has to ask again,
 * and a spent Google quota must not turn every Arabic title into the second.
 */
test("a source that refused to be asked does not erase another source's miss", async () => {
  const answer = await firstCover([
    { source: "open-library", run: async () => ({ kind: "none" as const }) },
    { source: "google-books", run: async () => ({ kind: "silent" as const }) },
  ]);
  assert.deepEqual(answer, { cover: null, definite: true });
});

test("nothing but silence is not a fact", async () => {
  const answer = await firstCover([
    { source: "open-library", run: async () => ({ kind: "silent" as const }) },
    { source: "google-books", run: async () => ({ kind: "silent" as const }) },
  ]);
  assert.deepEqual(answer, { cover: null, definite: false });
});

test("a source that failed still ends the chain without an answer", async () => {
  const answer = await firstCover([
    { source: "open-library", run: async () => ({ kind: "none" as const }) },
    { source: "google-books", run: async () => ({ kind: "unknown" as const }) },
  ]);
  assert.deepEqual(answer, { cover: null, definite: false });
});

/**
 * The cache key carries the size class, so the small image a card resolves is never handed to the
 * detail page, which draws its cover three times as wide.
 */
test("a row's cover and a card's cover are separate cache entries", () => {
  // A row is served from Open Library's medium; a card and the detail page need its large, so they
  // share one entry and a row never overwrites it with a smaller image.
  assert.notEqual(isbnCacheKey("9789953874630", "S"), isbnCacheKey("9789953874630", "M"));
  assert.equal(isbnCacheKey("9789953874630", "M"), isbnCacheKey("9789953874630", "L"));
  assert.notEqual(
    titleCacheKey("بين القصرين", "نجيب محفوظ", "S"),
    titleCacheKey("بين القصرين", "نجيب محفوظ", "L"),
  );
  assert.equal(sizeOf("M"), "M");
  assert.equal(sizeOf("L"), "L");
  assert.equal(sizeOf(null), "L");
  assert.equal(sizeOf("nonsense"), "L");
});


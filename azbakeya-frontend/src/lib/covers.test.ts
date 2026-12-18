import test from "node:test";
import assert from "node:assert/strict";
import { authorMatches, normaliseTitle, titleMatches, titleWords } from "./covers.ts";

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

test("an author matches on any shared name word, and a missing author never blocks", () => {
  assert.equal(authorMatches("J. D. Salinger", "J. D. Salinger"), true);
  assert.equal(authorMatches("Salinger", "J.D. Salinger"), true);
  assert.equal(authorMatches("أحلام مستغانمي", "Ahlam Mosteghanemi"), false);
  assert.equal(authorMatches(null, "Anyone"), true);
  assert.equal(authorMatches("Salinger", null), false);
});

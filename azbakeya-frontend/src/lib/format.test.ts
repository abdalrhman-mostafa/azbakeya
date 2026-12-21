import test from "node:test";
import assert from "node:assert/strict";
import { formatDate, formatTime } from "./format.ts";

/**
 * Times are Cairo times.
 *
 * Both helpers used to read the UTC parts, so every message and notification showed a clock two
 * hours behind the wall, and anything published just after midnight carried the previous day's
 * date. These instants are the ones that were visibly wrong.
 */

test("an evening message shows the Cairo clock, not UTC", () => {
  // 21:05 UTC is 23:05 in Cairo (EET, UTC+2 in winter).
  assert.equal(formatTime("2026-12-20T21:05:00Z"), "11:05 PM");
});

test("a message just after midnight shows the new day, not the old one", () => {
  // 22:30 UTC on the 20th is 00:30 on the 21st in Cairo.
  assert.equal(formatDate("2026-12-20T22:30:00Z"), "21 Dec 2026");
  assert.equal(formatTime("2026-12-20T22:30:00Z"), "12:30 AM");
});

test("midday is unchanged, which is the case that hid the bug", () => {
  assert.equal(formatTime("2026-12-20T10:00:00Z"), "12:00 PM");
  assert.equal(formatDate("2026-12-20T10:00:00Z"), "20 Dec 2026");
});

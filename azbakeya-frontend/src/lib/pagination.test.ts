import { test } from "node:test";
import assert from "node:assert/strict";
import { pageWindow } from "./browse.ts";

test("a short catalogue shows every page", () => {
  assert.deepEqual(pageWindow(2, 4), [1, 2, 3, 4]);
});

test("a long catalogue shows the ends, the window and a gap", () => {
  assert.deepEqual(pageWindow(6, 80), [1, "gap", 4, 5, 6, 7, 8, "gap", 80]);
});

test("near the start there is only one gap", () => {
  assert.deepEqual(pageWindow(1, 80), [1, 2, 3, "gap", 80]);
});

test("near the end there is only one gap", () => {
  assert.deepEqual(pageWindow(80, 80), [1, "gap", 78, 79, 80]);
});

test("the window never runs past either end", () => {
  assert.deepEqual(pageWindow(2, 5), [1, 2, 3, 4, 5]);
});

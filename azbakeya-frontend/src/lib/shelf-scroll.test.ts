import { test } from "node:test";
import assert from "node:assert/strict";
import { dragDelta, measureScrollSign, stepDelta } from "./shelf-scroll.ts";

test("a scroller that counts positive is measured as positive", () => {
  const element = { scrollLeft: 0, clamp: 400 };
  const probe = {
    get scrollLeft() {
      return this._v;
    },
    set scrollLeft(value: number) {
      this._v = Math.max(0, Math.min(value, 400));
    },
    _v: 0,
  };
  assert.equal(measureScrollSign(probe), 1);
  assert.equal(probe._v, 0, "the element is put back where it started");
  void element;
});

test("a scroller that counts negative is measured as negative", () => {
  const probe = {
    get scrollLeft() {
      return this._v;
    },
    set scrollLeft(value: number) {
      // a right-to-left scroller counts from 0 down to -400
      this._v = Math.max(-400, Math.min(value, 0));
    },
    _v: 0,
  };
  assert.equal(measureScrollSign(probe), -1);
  assert.equal(probe._v, 0);
});

test("in a left-to-right scroller the content follows the finger", () => {
  // dragging right shows earlier content: scrollLeft falls
  assert.equal(dragDelta(30, 1), -30);
  assert.equal(dragDelta(-30, 1), 30);
});

test("in a modern right-to-left scroller the content follows the finger", () => {
  // dragging left shows the next book, which is to the left: scrollLeft falls from 0
  assert.equal(dragDelta(-30, -1), -30);
  assert.equal(dragDelta(30, -1), 30);
});

test("in an older right-to-left scroller the content follows the finger too", () => {
  assert.equal(dragDelta(-30, 1), 30);
  assert.equal(dragDelta(30, 1), -30);
});

test("a step towards the next book lands on the next book in every convention", () => {
  assert.equal(stepDelta(1, 200, 1), 200);
  assert.equal(stepDelta(1, 200, -1), -200);
  assert.equal(stepDelta(-1, 200, -1), 200);
});

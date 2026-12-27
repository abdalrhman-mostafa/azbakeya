/**
 * Which way a scroller's scrollLeft counts, and how far to move it.
 *
 * A horizontal scroller that reads right to left does not agree with itself across browsers: Chrome,
 * Firefox and recent Safari count scrollLeft negative from the right edge (0, -1, -2 …), and older
 * WebKit counts it positive (0, 1, 2 …). The shelf used to assume the negative one, which is why a
 * swipe could move the rail the wrong way on a browser that counts the other way. These helpers take
 * the sign measured on the element itself, so the same code follows the finger in both.
 *
 * The sign is +1 when scrollLeft grows towards the end of the rail, which is every left-to-right
 * scroller and the older right-to-left ones, and -1 when it grows negative, which is the modern
 * right-to-left ones.
 */
export type ScrollSign = 1 | -1;

/**
 * Measures the convention on a live element by moving it one pixel and reading it back. A scroller
 * that counts positive keeps the 1; one that counts negative clamps it back to where it was. The
 * element is put back where it started.
 */
export function measureScrollSign(element: { scrollLeft: number }): ScrollSign {
  const start = element.scrollLeft;
  element.scrollLeft = start + 1;
  const grew = element.scrollLeft > start;
  element.scrollLeft = start;
  return grew ? 1 : -1;
}

/**
 * The change in scrollLeft that makes the rail follow a pointer moving by dx: the content moves with
 * the finger, so a drag towards the start of the rail shows what comes before.
 */
export function dragDelta(dx: number, sign: ScrollSign): number {
  return -dx * sign;
}

/** The change in scrollLeft for one step towards `direction`, where 1 is towards the next book. */
export function stepDelta(direction: -1 | 1, distance: number, sign: ScrollSign): number {
  return direction * distance * sign;
}

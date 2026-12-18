import test from "node:test";
import assert from "node:assert/strict";
import { allow, clientAddress, COVER_MISS_BUDGET, PER_ROUTE } from "./rate-limit.ts";

/**
 * The limiter's job is to make a stream of *new* ISBNs expensive without getting in the way of a
 * page that shows a dozen covers. These tests pin the two halves of that: a budget is a budget, and
 * the cover budget is the one sized for a catalogue page rather than for a single lookup.
 */

function request(address: string): Request {
  return new Request("http://localhost/covers/9780140449136", {
    headers: { "x-forwarded-for": address },
  });
}

test("the nearest proxy's address is the client, not the client's own claim", () => {
  const spoofed = new Request("http://localhost/", {
    headers: { "x-forwarded-for": "1.1.1.1, 203.0.113.9" },
  });
  assert.equal(clientAddress(spoofed), "203.0.113.9");
  assert.equal(clientAddress(new Request("http://localhost/")), "unknown");
});

test("a client over its budget is refused, and the route budget is separate", () => {
  const route = "test-budget";
  const budget = { client: { limit: 2, windowMs: 60_000 }, route: { limit: 4, windowMs: 60_000 } };
  const address = "198.51.100.7";

  assert.equal(allow(route, request(address), budget), true);
  assert.equal(allow(route, request(address), budget), true);
  assert.equal(allow(route, request(address), budget), false);

  // A different address has its own client budget, but the route's is now spent.
  assert.equal(allow(route, request("198.51.100.8"), budget), true);
  assert.equal(allow(route, request("198.51.100.9"), budget), false);
});

test("a rotating address still runs into the route budget", () => {
  const route = "test-rotation";
  const budget = { client: { limit: 5, windowMs: 60_000 }, route: { limit: 2, windowMs: 60_000 } };

  assert.equal(allow(route, request("203.0.113.1"), budget), true);
  assert.equal(allow(route, request("203.0.113.2"), budget), true);
  assert.equal(allow(route, request("203.0.113.3"), budget), false);
});

test("the cover budget is sized for a catalogue page, not for one lookup", () => {
  // A page shows eight to twelve books, so ten pages of books nobody has looked at before is the
  // floor: paging through the catalogue must not empty the plates the way 60 a minute did.
  assert.ok(COVER_MISS_BUDGET.client.limit >= 10 * 12);
  assert.ok(COVER_MISS_BUDGET.route.limit > PER_ROUTE.limit);
});

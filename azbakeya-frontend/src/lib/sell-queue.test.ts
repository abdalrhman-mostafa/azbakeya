// The rule of the sitting: what is published, in what order, and where a refusal stops it. Every
// case below is one a seller can hit with ten books in the queue: a book refused for a missing
// photo in the middle, a plan that stops the run, and the ones after it, which must stay drafts.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  addBook,
  draftsInOrder,
  patchBook,
  publishQueue,
  readQueue,
  removeBook,
  writeQueue,
  type QueueBook,
} from "./sell-queue.ts";

const book = (id: string, title = id): QueueBook => ({
  id,
  title,
  coverUrl: null,
  priceEgp: 100,
  condition: "Good",
  status: "draft",
});

test("a book added twice is one row, and it moves to the end of the queue", () => {
  const items = addBook(addBook(addBook([], book("a")), book("b")), book("a", "a again"));
  assert.deepEqual(items.map((item) => item.id), ["b", "a"]);
  assert.equal(items[1].title, "a again");
});

test("a row edited in the queue keeps its place, and a removed row is gone", () => {
  const items = addBook(addBook([], book("a")), book("b"));
  assert.deepEqual(patchBook(items, "a", { priceEgp: 250 }).map((item) => item.priceEgp), [250, 100]);
  assert.deepEqual(removeBook(items, "a").map((item) => item.id), ["b"]);
});

test("only drafts are published, in the order they were added", () => {
  const items = [book("a"), { ...book("b"), status: "published" as const }, book("c")];
  assert.deepEqual(draftsInOrder(items).map((item) => item.id), ["a", "c"]);
});

test("the run stops at the first refusal and everything after it stays a draft", async () => {
  const items = [book("a"), book("b"), book("c"), book("d")];
  const asked: string[] = [];
  const run = await publishQueue(items, async (item) => {
    asked.push(item.id);
    return item.id === "b" ? { id: item.id, ok: false, refusal: "listing" } : { id: item.id, ok: true };
  });

  assert.deepEqual(asked, ["a", "b"], "nothing after the refusal is even asked about");
  assert.deepEqual(run.published, ["a"]);
  assert.equal(run.stoppedAt?.id, "b");
  assert.equal(run.stoppedAt?.refusal, "listing");
  assert.deepEqual(
    run.items.map((item) => item.status),
    ["published", "refused", "draft", "draft"],
  );
});

test("a plan refusal stops the run the same way, and is told apart from a listing refusal", async () => {
  const items = [book("a"), book("b")];
  const run = await publishQueue(items, async (item) =>
    item.id === "a" ? { id: item.id, ok: true } : { id: item.id, ok: false, refusal: "cap" },
  );
  assert.deepEqual(run.published, ["a"]);
  assert.equal(run.stoppedAt?.refusal, "cap");
  assert.equal(run.items[1].status, "refused");
});

test("a run with nothing refused publishes every draft and stops nowhere", async () => {
  const run = await publishQueue([book("a"), book("b")], async (item) => ({ id: item.id, ok: true }));
  assert.deepEqual(run.published, ["a", "b"]);
  assert.equal(run.stoppedAt, null);
});

test("the sitting survives a round trip through the browser, and rubbish is an empty sitting", () => {
  const items = [book("a"), { ...book("b"), status: "published" as const }];
  assert.deepEqual(readQueue(writeQueue(items)), items);
  assert.deepEqual(readQueue(null), []);
  assert.deepEqual(readQueue("not json"), []);
  assert.deepEqual(readQueue('{"nope":true}'), []);
  // A row with no title cannot be a row in the queue: the title is what the seller reads.
  assert.deepEqual(readQueue('[{"id":"a"},{"title":"no id"}]'), []);
  assert.deepEqual(readQueue('[{"id":"a","title":"a"},{"title":"no id"}]').map((item) => item.id), ["a"]);
});

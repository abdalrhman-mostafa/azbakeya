// What a person actually reads when a push lands. The payload is written by the API and read by
// the service worker, which runs outside React and cannot import anything: the only way to know
// what it shows is to run the real file with a stubbed worker around it.
//
// The case that matters is the one that was broken: the API serialises camelCase, and a worker
// that read only PascalCase showed the generic "something new is waiting" for every notification
// the site ever sent. Both casings are checked here, because the fix keeps both readable.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");

/** The service worker, run once, with the browser pieces it touches replaced by records. */
function worker() {
  const listeners: Record<string, (event: unknown) => void> = {};
  const shown: { title: string; options: Record<string, unknown> }[] = [];

  const self = {
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      listeners[type] = fn;
    },
    skipWaiting: () => undefined,
    clients: { claim: async () => undefined, matchAll: async () => [] },
    registration: {
      showNotification: (title: string, options: Record<string, unknown>) => {
        shown.push({ title, options });
        return Promise.resolve();
      },
    },
    location: { origin: "https://azbakeya.com" },
  };

  vm.runInNewContext(source, { self, URL, console, Promise, Boolean });

  /** One push event, with whatever `data` the push service handed over. */
  const push = async (data: unknown) => {
    let waited: Promise<unknown> = Promise.resolve();
    listeners.push({
      data,
      waitUntil: (promise: Promise<unknown>) => {
        waited = promise;
      },
    });
    await waited;
    return shown[shown.length - 1];
  };

  return { push };
}

const json = (value: unknown) => ({ json: () => value, text: () => JSON.stringify(value) });

test("a camelCase payload, which is what the API sends, shows its own words and opens its own page", async () => {
  const notice = await worker().push(
    json({ title: "كتاب جديد من مكتبة النيل", body: "«زمن الخيول البيضاء» نزل في مكتبة النيل.", url: "/books/abc", tag: "listing-abc" }),
  );
  assert.equal(notice.title, "كتاب جديد من مكتبة النيل");
  assert.equal(notice.options.body, "«زمن الخيول البيضاء» نزل في مكتبة النيل.");
  assert.equal((notice.options.data as { url: string }).url, "/books/abc");
  assert.equal(notice.options.tag, "listing-abc");
});

test("a PascalCase payload, from an older build, still shows its own words", async () => {
  const notice = await worker().push(
    json({ Title: "New book from Nile Books", Body: "The Grapes of Wrath is now on Nile Books.", Url: "/books/abc", Tag: "listing-abc" }),
  );
  assert.equal(notice.title, "New book from Nile Books");
  assert.equal(notice.options.body, "The Grapes of Wrath is now on Nile Books.");
  assert.equal((notice.options.data as { url: string }).url, "/books/abc");
});

test("a payload with no words falls back to the generic sentence rather than an empty notification", async () => {
  const notice = await worker().push(json({}));
  assert.equal(notice.title, "أزبكية");
  assert.equal(notice.options.body, "فيه حاجة جديدة مستنياك.");
  assert.equal((notice.options.data as { url: string }).url, "/notifications");
});

test("a url that is not a site path is refused, so a notification cannot send a reader off the site", async () => {
  const notice = await worker().push(json({ title: "x", body: "y", url: "https://example.com/phish" }));
  assert.equal((notice.options.data as { url: string }).url, "/notifications");
});

test("plain text, which some senders post, is shown as the body", async () => {
  const notice = await worker().push({ json: () => { throw new Error("not json"); }, text: () => "حاجة جديدة" });
  assert.equal(notice.options.body, "حاجة جديدة");
  assert.equal(notice.title, "أزبكية");
});

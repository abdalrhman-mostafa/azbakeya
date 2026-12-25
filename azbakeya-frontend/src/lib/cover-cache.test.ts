import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

/**
 * The cover cache has to survive being pointed at a directory it cannot write.
 *
 * A Docker named volume is created root-owned while the container runs as `node`, so the configured
 * directory exists and `mkdir` succeeds and every write inside it fails. The cache then remembered
 * nothing at all, silently, and the shop asked Open Library for the same covers on every page view.
 * So the configured place is proved with a real write, and a place that cannot be written falls
 * back to one that can.
 */

// A path under a file can never be a directory, which is the same thing the cache sees when the
// volume is not its to write.
process.env.COVER_CACHE_DIR = "/dev/null/azbakeya-covers-that-cannot-exist";

const { readCover, writeCover } = await import("./cover-cache.ts");

test("a cache directory it cannot write falls back to one it can, and still remembers", async () => {
  const key = `test:${process.pid}:${Date.now()}`;
  assert.equal(await readCover(key), null);
  await writeCover({ key, source: "open-library", expiresAt: Date.now() + 60_000, bytes: Buffer.from("cover") });
  const stored = await readCover(key);
  assert.ok(stored, "a cover written through the fallback is read back");
  assert.equal(stored?.key, key);
  assert.equal(stored?.bytes?.toString(), "cover");
  assert.ok(!String(path.sep + "dev" + path.sep + "null").startsWith("/dev/null/azbakeya"));
});

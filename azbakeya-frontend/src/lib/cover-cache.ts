import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * The cover cache, on disk instead of in process memory.
 *
 * A resolved cover is a fact about a printed book and does not change, so it is worth keeping for a
 * month. Process memory could not do that job: every `next dev` reload, every restart and every
 * second instance started with an empty `Map`, so the same eight books went back to Open Library on
 * the first page after each one, and a lookup that had landed on one source could land on another.
 *
 * One small group of files per cover, under `COVER_CACHE_DIR` (default: a directory in the OS temp
 * dir, which survives a restart and is shared by every process on the machine):
 *
 *   <hash>.json                what the chain decided, and until when
 *   <hash>.img                 the upstream bytes
 *   <hash>.<stamp>.<size>.webp the rendered size, stamped with the image it came from, so a cover
 *                              that changes upstream after the month is not served from the old
 *                              rendering
 *
 * The key is hashed, so an ISBN or a title never becomes a filename and no key can escape the
 * directory. `bytes: null` with a future `expiresAt` is a real answer: "this book has no cover",
 * remembered for an hour.
 *
 * Eviction is least-recently-used: a read touches the file's mtime, and the sweep deletes the oldest
 * files first. The `Map` this replaces dropped the oldest *inserted* key, which is how a page
 * visited every day could go cold while a one-off lookup nobody repeated stayed.
 *
 * Every operation is best effort. A cache that cannot read or write is a cache that misses; it must
 * never be the reason a page fails.
 */

export type CoverSource = "open-library" | "google-books";

export interface StoredCover {
  key: string;
  source: CoverSource | null;
  expiresAt: number;
  /** The upstream bytes, or null for a remembered "no cover". */
  bytes: Buffer | null;
}

const MAX_ENTRIES = 4000;
const MAX_BYTES = 256 * 1024 * 1024;
/** Writes between sweeps: often enough to keep the directory bounded, rare enough to be free. */
const SWEEP_EVERY = 200;
/** A rendered file with no metadata beside it is a leftover from a crash, not an answer. */
const ORPHAN_MS = 24 * 60 * 60 * 1000;

let root: string | null = null;
let writes = 0;
let sweeping: Promise<void> | null = null;

function defaultDir(): string {
  return process.env.COVER_CACHE_DIR?.trim() || path.join(os.tmpdir(), "azbakeya-covers");
}

/**
 * Whether this directory can actually be written, which `mkdir` alone does not answer.
 *
 * A Docker named volume is created root-owned, and the container runs as `node`, so
 * `/var/cache/azbakeya-covers` exists, `mkdir` succeeds, and every write inside it fails. That was
 * the whole cache, switched off in production and on in development, with nothing in the log to say
 * so: the shop asked Open Library for the same covers on every page view. So the directory is
 * proved with a real write before it is trusted.
 */
async function writable(place: string): Promise<boolean> {
  try {
    await fs.mkdir(place, { recursive: true });
    const probe = path.join(place, `.probe-${process.pid}-${Math.random().toString(16).slice(2)}`);
    await fs.writeFile(probe, "ok");
    await fs.rm(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}

async function dir(): Promise<string> {
  if (root !== null) return root;
  const wanted = defaultDir();
  if (await writable(wanted)) {
    root = wanted;
    return root;
  }
  // The configured place is not ours to write. A cache that lives only as long as the container is
  // worth much more than no cache, and saying so once is how a misconfigured volume gets noticed.
  const fallback = path.join(os.tmpdir(), "azbakeya-covers");
  if (fallback !== wanted && (await writable(fallback))) {
    console.warn(
      `[covers] ${wanted} is not writable; resolved covers are cached in ${fallback} instead, ` +
        "which a redeploy does not keep.",
    );
    root = fallback;
    return root;
  }
  console.warn("[covers] no writable cover cache: every cover is resolved from upstream on every request.");
  root = "";
  return root;
}

function hash(key: string): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 40);
}

async function touch(file: string): Promise<void> {
  const now = new Date();
  await fs.utimes(file, now, now).catch(() => undefined);
}

async function writeAtomic(file: string, body: Buffer): Promise<void> {
  const temporary = `${file}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
  await fs.writeFile(temporary, body);
  await fs.rename(temporary, file);
}

async function remove(base: string): Promise<void> {
  await Promise.all(
    [".json", ".img"].map((extension) => fs.rm(base + extension, { force: true }).catch(() => undefined)),
  );
}

export async function readCover(key: string): Promise<StoredCover | null> {
  const place = await dir();
  if (!place) return null;
  const base = path.join(place, hash(key));
  try {
    const meta = JSON.parse(await fs.readFile(`${base}.json`, "utf8")) as {
      key?: string;
      source?: CoverSource | null;
      expiresAt?: number;
      hasBytes?: boolean;
    };
    if (!meta || typeof meta.expiresAt !== "number" || meta.expiresAt <= Date.now()) {
      await remove(base);
      return null;
    }
    const bytes = meta.hasBytes ? await fs.readFile(`${base}.img`) : null;
    await touch(`${base}.json`);
    if (bytes) await touch(`${base}.img`);
    return { key: meta.key ?? key, source: meta.source ?? null, expiresAt: meta.expiresAt, bytes };
  } catch {
    return null;
  }
}

/** Whether this key already has an unexpired answer, without reading the image. */
export async function hasCover(key: string): Promise<boolean> {
  const place = await dir();
  if (!place) return false;
  try {
    const meta = JSON.parse(await fs.readFile(path.join(place, `${hash(key)}.json`), "utf8")) as {
      expiresAt?: number;
    };
    return typeof meta.expiresAt === "number" && meta.expiresAt > Date.now();
  } catch {
    return false;
  }
}

export async function writeCover(entry: StoredCover): Promise<void> {
  const place = await dir();
  if (!place) return;
  const base = path.join(place, hash(entry.key));
  try {
    if (entry.bytes) await writeAtomic(`${base}.img`, entry.bytes);
    else await fs.rm(`${base}.img`, { force: true }).catch(() => undefined);
    await writeAtomic(
      `${base}.json`,
      Buffer.from(
        JSON.stringify({
          key: entry.key,
          source: entry.source,
          expiresAt: entry.expiresAt,
          hasBytes: Boolean(entry.bytes),
        }),
      ),
    );
  } catch {
    // not remembering is allowed; failing the request is not
  }
  if (++writes % SWEEP_EVERY === 0) void sweep();
}

export async function readRender(key: string, stamp: string, size: string): Promise<Buffer | null> {
  const place = await dir();
  if (!place) return null;
  const file = path.join(place, `${hash(key)}.${stamp}.${size}.webp`);
  try {
    const body = await fs.readFile(file);
    await touch(file);
    return body;
  } catch {
    return null;
  }
}

export async function writeRender(key: string, stamp: string, size: string, body: Buffer): Promise<void> {
  const place = await dir();
  if (!place) return;
  const file = path.join(place, `${hash(key)}.${stamp}.${size}.webp`);
  try {
    await writeAtomic(file, body);
  } catch {
    // as above: the render is served either way
  }
  if (++writes % SWEEP_EVERY === 0) void sweep();
}

/**
 * Drops what has expired, then the least recently used files until the directory is under both
 * caps. One sweep at a time; a second caller joins the one in flight.
 */
export async function sweep(): Promise<void> {
  if (sweeping) return sweeping;
  sweeping = (async () => {
    const place = await dir();
    if (!place) return;
    try {
      const names = await fs.readdir(place);
      const now = Date.now();
      const files: { name: string; mtime: number; size: number }[] = [];
      const expiry = new Map<string, number>();

      for (const name of names) {
        if (name.endsWith(".tmp")) continue;
        const full = path.join(place, name);
        const info = await fs.stat(full).catch(() => null);
        if (!info) continue;
        files.push({ name, mtime: info.mtimeMs, size: info.size });
        if (name.endsWith(".json")) {
          const meta = await fs.readFile(full, "utf8").catch(() => null);
          if (!meta) continue;
          try {
            const parsed = JSON.parse(meta) as { expiresAt?: number };
            expiry.set(name.slice(0, -5), typeof parsed.expiresAt === "number" ? parsed.expiresAt : 0);
          } catch {
            expiry.set(name.slice(0, -5), 0);
          }
        }
      }

      const doomed = new Set<string>();
      for (const file of files) {
        const base = file.name
          .replace(/\.(json|img)$/, "")
          .replace(/\.[0-9a-f]{8}\.[A-Z]\.webp$/, "")
          .replace(/\.[A-Z]\.webp$/, "");
        const until = expiry.get(base);
        const expired = until !== undefined && until <= now;
        const orphan = until === undefined && file.name.endsWith(".webp") && now - file.mtime > ORPHAN_MS;
        if (expired || orphan) doomed.add(file.name);
      }

      let count = files.length - doomed.size;
      let bytes = files.reduce((sum, file) => (doomed.has(file.name) ? sum : sum + file.size), 0);
      if (count > MAX_ENTRIES || bytes > MAX_BYTES) {
        for (const file of [...files].sort((a, b) => a.mtime - b.mtime)) {
          if (count <= MAX_ENTRIES && bytes <= MAX_BYTES) break;
          if (doomed.has(file.name)) continue;
          doomed.add(file.name);
          count -= 1;
          bytes -= file.size;
        }
      }

      await Promise.all(
        [...doomed].map((name) => fs.rm(path.join(place, name), { force: true }).catch(() => undefined)),
      );
    } catch {
      // a sweep that fails changes nothing
    } finally {
      sweeping = null;
    }
  })();
  return sweeping;
}

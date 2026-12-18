/**
 * A fixed-window limiter for the two routes that spend someone else's quota.
 *
 * `/covers/{isbn}` and `/isbn/{isbn}` each call Open Library and Google Books. Google Books has a
 * per-IP daily quota and no key here, so a script walking ISBNs can exhaust it and leave every real
 * visitor without covers or lookups for the rest of the day. The per-ISBN caches in front of those
 * calls make a repeated ISBN free; this makes a stream of new ones expensive.
 *
 * It is in memory and per server instance on purpose: the point is to slow a single client's loop,
 * not to enforce a global quota. A second instance has its own counters and a restart clears them.
 * A real global cap belongs at the edge, in Cloudflare.
 */

type Window = { count: number; resetsAt: number };

const windows = new Map<string, Window>();
const MAX_KEYS = 10_000;

export type Limit = { limit: number; windowMs: number };

/** Per client: a minute, and far more than a person scanning books by hand will ever need. */
export const PER_CLIENT: Limit = { limit: 60, windowMs: 60_000 };

/** Per route: the cap a forged X-Forwarded-For cannot escape, because it ignores the address. */
export const PER_ROUTE: Limit = { limit: 240, windowMs: 60_000 };

function consume(key: string, { limit, windowMs }: Limit): boolean {
  const now = Date.now();
  const current = windows.get(key);

  if (!current || current.resetsAt <= now) {
    if (windows.size >= MAX_KEYS) windows.clear();
    windows.set(key, { count: 1, resetsAt: now + windowMs });
    return true;
  }

  if (current.count >= limit) return false;
  current.count += 1;
  return true;
}

/**
 * The address the request came from, as the nearest proxy wrote it. The right-most entry is the one
 * added by the proxy that talked to us; anything to its left came from the client.
 */
export function clientAddress(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (!forwarded) return "unknown";
  const hops = forwarded.split(",");
  return hops[hops.length - 1]?.trim() || "unknown";
}

/**
 * Whether this request may go on to call the upstream. Counts the route and the client together, so
 * a client that rotates its address still runs into the route's own budget.
 */
export function allow(route: string, request: Request): boolean {
  const routeOk = consume(`${route}:route`, PER_ROUTE);
  const clientOk = consume(`${route}:client:${clientAddress(request)}`, PER_CLIENT);
  return routeOk && clientOk;
}

/** The answer for a request that has spent its budget. */
export function tooManyRequests(): Response {
  return new Response("Too many lookups from this address. Try again in a minute.", {
    status: 429,
    headers: { "retry-after": "60", "cache-control": "no-store" },
  });
}

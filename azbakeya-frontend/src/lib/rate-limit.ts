/**
 * A fixed-window limiter for the routes that spend someone else's quota.
 *
 * `/covers/*` and `/isbn/{isbn}` each call Open Library and Google Books. Google Books has a
 * per-IP daily quota and no key here, so a script walking ISBNs can exhaust it and leave every real
 * visitor without covers or lookups for the rest of the day. The per-ISBN caches in front of those
 * calls make a repeated ISBN free; this makes a stream of new ones expensive.
 *
 * Two budgets, because the two kinds of route are asked for very differently:
 *
 *   - `/isbn/{isbn}` is one deliberate lookup the seller started, so a minute's worth of them is
 *     already far more than a person scanning books by hand will ever need.
 *   - `/covers/*` is an image the catalogue page asks for once per book on the page, and asks for
 *     again every time the page is opened. The route only spends a token when it is about to reach
 *     an upstream, so a cover that is already resolved costs nothing, and the budget is sized for a
 *     person paging through the catalogue rather than for a single lookup.
 *
 * It is in memory and per server instance on purpose: the point is to slow a single client's loop,
 * not to enforce a global quota. A second instance has its own counters and a restart clears them.
 * A real global cap belongs at the edge, in Cloudflare.
 */

type Window = { count: number; resetsAt: number };

const windows = new Map<string, Window>();
const MAX_KEYS = 10_000;

export type Limit = { limit: number; windowMs: number };
export type Budget = { client: Limit; route: Limit };

/** Per client: a minute, and far more than a person scanning books by hand will ever need. */
export const PER_CLIENT: Limit = { limit: 60, windowMs: 60_000 };

/** Per route: the cap a forged X-Forwarded-For cannot escape, because it ignores the address. */
export const PER_ROUTE: Limit = { limit: 240, windowMs: 60_000 };

/**
 * A cover lookup that will reach an upstream. The per-client figure is what a catalogue page needs:
 * a page shows eight to twelve books, so a hundred a minute is ten pages of books nobody has looked
 * at before. The route figure keeps one busy address from spending the shared Google Books quota.
 */
export const COVER_MISS_BUDGET: Budget = {
  client: { limit: 120, windowMs: 60_000 },
  route: { limit: 400, windowMs: 60_000 },
};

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
  if (forwarded) {
    const hops = forwarded.split(",");
    const nearest = hops[hops.length - 1]?.trim();
    if (nearest) return nearest;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Whether this request may go on to call the upstream. Counts the route and the client together, so
 * a client that rotates its address still runs into the route's own budget.
 */
export function allow(route: string, request: Request, budget: Budget = {
  client: PER_CLIENT,
  route: PER_ROUTE,
}): boolean {
  const routeOk = consume(`${route}:route`, budget.route);
  const clientOk = consume(`${route}:client:${clientAddress(request)}`, budget.client);
  return routeOk && clientOk;
}

/** The answer for a request that has spent its budget. */
export function tooManyRequests(): Response {
  return new Response("Too many lookups from this address. Try again in a minute.", {
    status: 429,
    headers: { "retry-after": "60", "cache-control": "no-store" },
  });
}

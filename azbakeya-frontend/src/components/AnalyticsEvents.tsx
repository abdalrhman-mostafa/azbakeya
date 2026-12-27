"use client";

import { useEffect } from "react";

import { track } from "@/lib/analytics";

/**
 * The two page events that are not a page view: a book opened, and a search run.
 *
 * Both render nothing. They are here rather than in the pages so that a page stays a server
 * component, and so the one place that decides what an event may carry is `lib/analytics.ts`.
 */

/** One book opened. The id is the listing's, which is public: it is in the address. */
export function BookView({ listingId }: { listingId: string }) {
  useEffect(() => {
    track("book_view", { listing_id: listingId });
  }, [listingId]);
  return null;
}

/**
 * A search that returned something, or nothing.
 *
 * The same search fires once per visit rather than once per page: paging through the results is the
 * same search, and counting each page as a new one would report one reader as five.
 */
const counted = new Set<string>();

export function SearchEvent({
  query,
  results,
  where,
}: {
  query: string;
  results: number;
  where: "catalogue" | "shop";
}) {
  useEffect(() => {
    const term = query.trim();
    if (!term) return;
    const key = `${where}:${term}:${results}`;
    if (counted.has(key)) return;
    counted.add(key);
    track("search", { search_term: term, results, where });
  }, [query, results, where]);
  return null;
}

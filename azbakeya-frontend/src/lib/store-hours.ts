/**
 * The shapes a store page reads, and the one rule for the jsonb column that holds a branch's
 * opening hours. Nothing here touches the network, so a client component can use it.
 */

/** The store record the API keeps for a bookstore account (auth.bookstore_profiles). */
export interface ApiStoreProfile {
  userId: string;
  storeName: string;
  bio: string | null;
  listingCap: number | null;
  verifiedAt: string | null;
  createdAt: string;
}

/** One branch. `workingHours` is the jsonb column exactly as the API hands it over: text. */
export interface ApiBranch {
  id: string;
  storeUserId: string;
  label: string | null;
  streetAddress: string;
  districtId: number | null;
  lat: number | null;
  lng: number | null;
  phone: string | null;
  workingHours: string | null;
  /** The shop's own note on how to reach this branch, or null when it has not written one. */
  directions: string | null;
}

export interface MyStore {
  profile: ApiStoreProfile | null;
  branches: ApiBranch[];
  activeListings: number;
  listingCap: number | null;
}

/**
 * Opening hours are one free-text line in this UI and a jsonb column in the database. The manager
 * writes `{"note": "..."}`; this reads that shape, a bare JSON string, or an object keyed by day,
 * so a branch saved by another client still shows something true instead of nothing.
 */
export function workingHoursText(value: string | null | undefined): string {
  if (!value) return "";

  const raw = value.trim();
  if (!raw) return "";

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // Not JSON at all: it is the line itself.
    return raw;
  }

  if (typeof parsed === "string") return parsed;

  if (parsed && typeof parsed === "object") {
    return Object.entries(parsed as Record<string, unknown>)
      .filter(([, text]) => typeof text === "string" && text.trim() !== "")
      .map(([key, text]) => (key === "note" ? String(text) : `${key}: ${String(text)}`))
      .join(" · ");
  }

  return "";
}

/** The jsonb value the manager sends for one free-text hours line. */
export function workingHoursPayload(text: string): { note: string } {
  return { note: text };
}

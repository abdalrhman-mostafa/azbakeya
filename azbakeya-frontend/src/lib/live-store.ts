import { apiGetServer } from "@/lib/api-server";
import type { MyStore } from "@/lib/store-hours";

export type { ApiBranch, ApiStoreProfile, MyStore } from "@/lib/store-hours";

/**
 * The signed-in user's own store, read with that user's cookie. Null when the API cannot be
 * reached, so the page can say so instead of rendering an empty form that could never save.
 */
export async function liveMyStore(): Promise<MyStore | null> {
  const body = await apiGetServer<Partial<MyStore>>("/api/bookstores/me");
  if (!body) return null;

  return {
    profile: body.profile ?? null,
    branches: body.branches ?? [],
    activeListings: body.activeListings ?? 0,
    listingCap: body.listingCap ?? null,
  };
}

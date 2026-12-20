import { apiGet } from "@/lib/api";
import { plateToneOf, type ApiListing, type ApiProposal } from "@/lib/live";
import type { ExchangeProposal, ExchangeStatus } from "@/data/types";

const STATUSES: Record<string, ExchangeStatus> = {
  PENDING: "Pending",
  ACCEPTED: "Accepted",
  DECLINED: "Rejected",
  COUNTERED: "Pending",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  EXPIRED: "Cancelled",
};

/**
 * Turns API proposals into the shape the exchanges page renders. The API does not expose the other
 * party's name on a proposal, so the row says "a buyer" or "a seller" rather than inventing one.
 */
export async function toExchangeProposals(
  proposals: ApiProposal[],
  currentUserId?: string,
): Promise<ExchangeProposal[]> {
  if (proposals.length === 0) return [];

  const listingCache = new Map<string, ApiListing | null>();
  async function listing(id: string): Promise<ApiListing | null> {
    if (listingCache.has(id)) return listingCache.get(id) ?? null;
    const detail = await apiGet<{ listing: ApiListing }>(`/api/listings/${id}`);
    listingCache.set(id, detail?.listing ?? null);
    return detail?.listing ?? null;
  }

  return Promise.all(
    proposals.map(async (proposal) => {
      const wanted = await listing(proposal.targetListingId);
      const offered = proposal.offeredListingIds[0]
        ? await listing(proposal.offeredListingIds[0])
        : null;
      // Every caller passes the signed-in id. The fallback is only for a page with no session,
      // and it must not claim the proposal was sent by this account.
      const outgoing = currentUserId ? proposal.proposerId === currentUserId : false;

      return {
        id: proposal.id,
        direction: outgoing ? ("outgoing" as const) : ("incoming" as const),
        wantedListingId: proposal.targetListingId,
        targetTitle: wanted?.title ?? "",
        targetAuthor: wanted?.authorText ?? "",
        targetCoverUrl: wanted?.coverUrl ?? null,
        targetIsbn: wanted?.isbn13 ?? undefined,
        targetTone: wanted ? plateToneOf(wanted) : undefined,
        offeredTitle: offered?.title ?? "Offered book",
        offeredAuthor: offered?.authorText ?? "",
        cashDifferenceEgp: proposal.cashDifferenceEgp === 0 ? null : proposal.cashDifferenceEgp,
        message:
          proposal.cashDifferenceEgp === 0
            ? "Straight swap, no cash difference."
            : `Cash difference of ${proposal.cashDifferenceEgp} EGP agreed with the proposal.`,
        status: STATUSES[proposal.status] ?? "Pending",
        createdAt: proposal.createdAt,
        counterpartName: outgoing ? "a seller" : "a buyer",
      } as ExchangeProposal;
    }),
  );
}

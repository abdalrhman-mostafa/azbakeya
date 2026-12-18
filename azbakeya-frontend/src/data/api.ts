/**
 * Every page reads through the functions in this folder. To move to a live
 * backend, replace the sample arrays with these calls and keep the same
 * component props: nothing in `src/components` knows where data comes from.
 *
 *   GET    /api/listings?q=&genre=&governorate=&sort=   → BookListing[]
 *   GET    /api/listings/:id                            → BookListing
 *   POST   /api/listings                                → BookListing
 *   PATCH  /api/listings/:id                            → BookListing
 *   DELETE /api/listings/:id                            → { id }
 *   GET    /api/sellers/:id                             → Seller
 *   GET    /api/favorites                               → string[]
 *   POST   /api/favorites                               → { listingId }
 *   GET    /api/conversations                           → Conversation[]
 *   POST   /api/conversations/:id/messages              → Message
 *   GET    /api/exchanges                               → ExchangeProposal[]
 *   POST   /api/exchanges                               → ExchangeProposal
 *   GET    /api/notifications                           → AppNotification[]
 *   POST   /api/notifications/read                      → { count }
 *   GET    /api/reports                                 → Report[]
 *   POST   /api/reports                                 → Report
 */
export const API_BASE = "/api";

export const ENDPOINTS = {
  listings: `${API_BASE}/listings`,
  listing: (id: string) => `${API_BASE}/listings/${id}`,
  seller: (id: string) => `${API_BASE}/sellers/${id}`,
  favorites: `${API_BASE}/favorites`,
  conversations: `${API_BASE}/conversations`,
  exchanges: `${API_BASE}/exchanges`,
  notifications: `${API_BASE}/notifications`,
  reports: `${API_BASE}/reports`,
} as const;

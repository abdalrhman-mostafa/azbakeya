import type { Report } from "./types";

export const REPORTS: Report[] = [
  {
    id: "rp-01",
    listingId: "bk-09",
    reason: "Wrong price",
    detail:
      "The listing shows 75 EGP but the seller asked for 175 EGP in messages.",
    reportedBy: "Youssef Kamel",
    reportedAt: "2026-12-15T12:20:00Z",
    status: "Open",
  },
  {
    id: "rp-02",
    listingId: "bk-17",
    reason: "Suspected counterfeit",
    detail: "Cover art does not match the Penguin Classics printing it claims.",
    reportedBy: "Salma Hany",
    reportedAt: "2026-12-14T09:10:00Z",
    status: "Open",
  },
  {
    id: "rp-03",
    listingId: "bk-14",
    reason: "Duplicate listing",
    detail: "Same photos as another listing from a different account.",
    reportedBy: "Nour Abdelrahman",
    reportedAt: "2026-12-12T17:45:00Z",
    status: "Hidden",
  },
  {
    id: "rp-04",
    listingId: "bk-16",
    reason: "Book already sold",
    detail: "Seller confirmed the copy was sold last week.",
    reportedBy: "Karim Fathy",
    reportedAt: "2026-12-09T13:05:00Z",
    status: "Restored",
  },
];

import type { Conversation } from "./types";

export const CONVERSATIONS: Conversation[] = [
  {
    id: "cv-01",
    listingId: "bk-03",
    sellerId: "s7",
    buyerName: "Karim Fathy",
    unread: 2,
    messages: [
      {
        id: "m1",
        from: "me",
        body: "Hi Karim, is Clean Code still available? I can pick it up from Dokki this week.",
        at: "2026-12-16T09:12:00Z",
      },
      {
        id: "m2",
        from: "them",
        body: "Still available. The highlighting is pencil only, so it erases if you care about that.",
        at: "2026-12-16T09:41:00Z",
      },
      {
        id: "m3",
        from: "them",
        body: "I am at the shop on Tahrir Street until 9pm most days. Thursday works.",
        at: "2026-12-16T09:42:00Z",
      },
    ],
  },
  {
    id: "cv-02",
    listingId: "bk-11",
    sellerId: "s6",
    buyerName: "Shorouk Bookstore",
    unread: 0,
    messages: [
      {
        id: "m1",
        from: "them",
        body: "Hello Nour, we saw your exchange listing for the Cairo Trilogy. Would you take a copy of Palace Walk in the 2001 printing plus 150 EGP?",
        at: "2026-12-15T14:05:00Z",
      },
      {
        id: "m2",
        from: "me",
        body: "Maybe. Can you send a photo of the spine? Mine is in very good shape and I would like the trade to match.",
        at: "2026-12-15T15:22:00Z",
      },
    ],
  },
  {
    id: "cv-03",
    listingId: "bk-08",
    sellerId: "s3",
    buyerName: "Diwan Bookstore",
    unread: 1,
    messages: [
      {
        id: "m1",
        from: "them",
        body: "Four sealed copies left, all board book. We can hold two for you at the Zamalek branch until Saturday.",
        at: "2026-12-16T11:30:00Z",
      },
    ],
  },
  {
    id: "cv-04",
    listingId: "bk-18",
    sellerId: "s5",
    buyerName: "Salma Hany",
    unread: 0,
    messages: [
      {
        id: "m1",
        from: "me",
        body: "Is the dust jacket on Deep Work still intact?",
        at: "2026-12-13T18:02:00Z",
      },
      {
        id: "m2",
        from: "them",
        body: "Intact, one small crease at the top of the back flap. Sending a photo now.",
        at: "2026-12-13T18:40:00Z",
      },
      {
        id: "m3",
        from: "me",
        body: "Perfect, I will take it. Can you meet in Sidi Gaber on Friday?",
        at: "2026-12-13T19:05:00Z",
      },
    ],
  },
];

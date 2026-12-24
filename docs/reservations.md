# Reservations — a buyer holds a book for twelve hours

Built on `fix/from-main-20261224`. This page used to say the feature belonged to another side; it
now records what shipped and the rules it enforces.

## The owner's design, as agreed

1. **احجز الكتاب** on the book page, for a signed-in buyer with a confirmed address — the same rule
   that governs selling and messaging.
2. Pressing it takes the listing out of browse, search and every list at once. Its own page keeps
   working, says it is reserved, and the seller sees who is holding it.
3. The seller is told, and gets two answers: **confirm the sale**, or **release** the hold.
4. Confirm marks it sold and keeps it out of the catalogue. Release puts it back on the shelf.
5. If nobody acts, the hold lapses on its own after **12 hours**. Nothing stays hidden because
   someone forgot.
6. One account may hold at most **two** live reservations at once.
7. A seller can still mark a book **sold directly**, because plenty of sales happen by phone. If a
   buyer is holding it, the site asks once, naming the hold, then does it and tells the buyer at once.

Two constraints, both honoured: the lapse runs on the server (the worker's `expire-reservations`
job, every tick), and the seller can see and answer a hold from the book page and from the dashboard
row, not only from an email.

## Where it lives

| Piece | File |
| --- | --- |
| The table, its indexes and the one-live-hold rule | `database/migrations/027_reservations.sql` |
| Reservation states and the two constants (12 hours, 2 holds) | `src/Azbakeya.Domain/Catalog/ReservationEnums.cs` |
| The transactions, the row locks, the cap, the sweep | `src/Azbakeya.Infrastructure/Database/ReservationRepository.cs` |
| `POST/DELETE /api/listings/{id}/reservation`, `…/confirm`, `…/release`, `GET /api/reservations/mine` | `Modules/Azbakeya.Modules.Catalog/ReservationEndpoints.cs` |
| `hold` on every listing response | `Modules/Azbakeya.Modules.Catalog/CatalogContracts.cs` |
| The two mails | `src/Azbakeya.Infrastructure/Email/EmailNotices.cs` |
| The sweep | `src/Azbakeya.Worker/Jobs/WorkerJobs.cs` (`ExpireReservationsAsync`) |
| The panel, the button, the dashboard answers | `azbakeya-frontend/src/components/ReservationPanel.tsx`, `DashboardClient.tsx` |
| The tests | `tests/Azbakeya.IntegrationTests/ReservationsApiTests.cs` |

## Three holds, one word

`RESERVED` means three different things on this branch, and they end differently. That is why the
sweep reads `catalog.reservations` and nothing else.

| Hold | Recorded by | Ends when |
| --- | --- | --- |
| A buyer's reservation | a `PENDING` row in `catalog.reservations` | 12 hours pass, the buyer cancels, the seller confirms or releases, or the seller sells it elsewhere |
| An accepted exchange | `exchange.proposals` with `status = 'ACCEPTED'` | the swap completes or the parties cancel — never on a timer |
| The seller's own *Mark reserved* | nothing: it is just the listing's status | the seller says so |

`GET /api/listings/{id}` carries a `hold` object (`kind`, `buyerName`, `expiresAt`, `mine`). The
holder's name is in the answer only for the seller and for the holder; a stranger learns that the
book is reserved, never by whom.

## Rules worth knowing

- **Only a single copy can be reserved.** A shop with five copies keeps selling them over the
  counter; holding the listing would take the whole shelf off the site.
- **The cap is counted under a lock.** `select … from auth.users where id = @buyerId for update`
  serialises that buyer's own clicks, then the live holds are counted and the third is refused. The
  partial unique index `reservations_one_live_per_listing_uq` decides the other race — two buyers on
  one book — and a loser gets `409`, not a second row.
- **Reserving opens no chat.** The seller's contact stays where it is and the handover is arranged
  the way it already was.
- **Nobody is told about their own click.** The buyer gets nothing for reserving or cancelling, the
  seller nothing for marking a book sold with no hold.
- **Mail only where it changes what someone does:** the seller when a hold arrives, the buyer when
  the book was sold to someone else. Both are claimed once per reservation, so a retry or a double
  tap sends nothing twice. Everything else is an in-app row and a push.
- **The invariant the tests assert:** a `PENDING` reservation whose listing is not `RESERVED` must
  never exist.

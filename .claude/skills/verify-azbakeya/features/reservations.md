# Reservations — holding a book for twelve hours

A buyer holds one book, the seller answers, and the hold lapses on its own if nobody does. The rules
are in `docs/reservations.md`; this file is how to prove them on the site.

## Sub-features

- `reserve-hold` puts a signed-in buyer's hold on a book and takes it out of the catalogue.
- `reserve-cancel` lets the buyer let go of a hold.
- `reserve-seller-answer` gives the seller confirm and release.
- `reserve-cap` refuses a third hold with the sentence that says so.
- `reserve-lapse` expires a hold after twelve hours, on the worker's tick.

## How to get to it (user POV)

- Sign in as a buyer whose address is confirmed, open a book page, and press `Reserve this book` /
  `احجز الكتاب` under the cover.
- As the seller, open the same page: the panel says who is holding it and offers the two answers.
- As the buyer, the dashboard's row for that book offers `Cancel hold` / `إلغاء الحجز`.

## Driving it with control

Preconditions:

- A signed-in, email-confirmed buyer. This is a writing journey, so it runs against a stack this
  run started (`control launch`), never against the live site.
- A listing that is `ACTIVE` and not the buyer's own.

- **Hold and let go.** Open the listing, press `Reserve this book`, read the panel back: it must
  name the hold and the time it ends. Then press `Cancel hold` and read the page again: the button
  must be back to `Reserve this book`.
- **The catalogue.** After a hold, the book must not appear in `/browse` or on the home shelf; its
  own page still answers and says it is reserved.
- **The cap.** Hold two books, then open a third: the panel must show the sentence from
  `reserve.capReached` naming two of two, and must not offer the button.
- **The seller's answer.** As the seller, the panel names the holder and offers confirm and release;
  release puts the book back on the shelf, confirm takes it out for good.
- **The lapse** is the worker's, not the page's: it needs `ExpireReservationsAsync` to run, which
  `control run` does not do. Prove it by running the worker once (`dotnet run --project
  src/Azbakeya.Worker -- --run-once`) with a hold whose `expires_at` is in the past, then reading the
  page.

## Where it lives

- `azbakeya-frontend/src/components/ReservationPanel.tsx` — the button, the two answers, the cap.
- `azbakeya-backend/Modules/Azbakeya.Modules.Catalog/ReservationEndpoints.cs` — the four routes.
- `azbakeya-backend/src/Azbakeya.Infrastructure/Database/ReservationRepository.cs` — the lock, the
  cap, the sweep.
- `.claude/skills/verify-reservations` — the model check for the two rules a test cannot reach.

## Gotchas

- The label differs by language: take it from `reserve.button` and `reserve.cancel`, never a literal.
- A signed-out visitor sees `reserve.signIn` instead of the button, so a journey that forgets to sign
  in proves only the sign-in pill.
- `RESERVED` means three different things on the site (a buyer's hold, an accepted exchange, the
  seller's own mark). Only the first is in `catalog.reservations`; see `docs/reservations.md`.
- A hold takes the listing out of every list, so a journey that expects to find the book in
  `/browse` after holding it is looking for a bug that is not there.

# Reservations — assigned to Eyad's side, not ours

**This feature belongs to the other team.** The owner handed it to Eyad's side, and the spec went to
them directly. Nothing in this repository is to be built for it by us: no migration, no endpoints, no
worker sweep, no buttons. This page exists so a later run reads the assignment instead of finding an
empty queue and starting the work.

If their branch arrives, the rule from `RUN.md` still holds: it is not merged. We read it, and anything
we want comes across as named commits the owner approves.

## What the owner asked for, in his design

1. A **احجز الكتاب** button on the book page, shown only to signed-in users whose email is verified —
   the same rule that governs the seller's phone number.
2. Pressing it takes the listing out of browse, search and every list immediately. Its own page keeps
   working and says it is reserved, and the seller can see who reserved it.
3. The seller is told someone reserved it, and gets two actions: **confirm the sale**, or **release**.
4. Confirm marks it sold and keeps it out of the catalogue. Release puts it straight back on the shelf.
5. If nobody acts, the reservation lapses on its own after **12 hours** and the listing returns.
   Nothing stays hidden because someone forgot.
6. One account can hold at most **two live reservations** at once, so it cannot be used to block other
   buyers.
7. Separately: a seller can mark a book **sold directly** from their own listings, with no reservation,
   because plenty of sales happen by phone.

Two constraints worth passing on, because they are the parts that are easy to get wrong:

- The lapse must run on the server, not in the browser. A closed tab must not leave a book hidden.
- The seller must be able to see and release a reservation from somewhere obvious in the site, not only
  from an email.

## What already exists here, so their side does not build it twice

- `ListingStatus` already has `RESERVED` beside `ACTIVE`, `SOLD` and `EXCHANGED`
  (`azbakeya-backend/src/Azbakeya.Domain/Catalog/ListingEnums.cs`).
- The exchange flow already sets `RESERVED` (`ExchangeRepository.cs`).
- The catalogue query already asks only for `l.status = 'ACTIVE'` (`ListingRepository.cs`), so a
  reserved listing drops out of browse, search and every list as soon as its status changes. No second
  filter is needed.
- There is no reservation record yet: nothing holds who reserved a listing or when it lapses. That is
  the actual work.

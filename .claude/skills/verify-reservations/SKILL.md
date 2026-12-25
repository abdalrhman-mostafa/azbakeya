---
name: verify-reservations
description: "Model-check the reservation rules — one live hold per book, two per buyer — with TLA+ before changing the hold, confirm, release, expiry or cap path. Use when a change touches catalog.reservations, ReservationRepository.cs, ReservationEndpoints.cs, the expire-reservations job, or the lock and index those rules rest on."
---

# Verify the reservation rules

A test checks the order of steps someone thought to write. These rules are about order: two buyers
pressing **احجز الكتاب** at the same moment, a buyer pressing it on a third book while the first two
counts are still in flight, a hold lapsing at the same second the seller confirms. The integration
tests run those steps one after another, so they never reach the case that breaks the cap.

Two promises are checked, and breaking either one sells a book twice or hides a shelf:

- **One live hold per book.** A listing never has two holders at once.
- **Two live holds per buyer.** One account never holds three books, which is what the row lock on
  `auth.users` in `ReservationRepository.cs` exists to prevent.

## Run it

```bash
.claude/skills/verify-reservations/run.sh
```

It downloads the TLA+ tools jar once (TLC 2026.12.24.201134, checked against a pinned sha256),
checks that the lock and the unique index the model assumes are still in the code, runs the model
with the lock (must pass), then runs it with the lock removed (must violate `NoBuyerOverTwo`). A
minute at most, usually two seconds.

## Draw it

The counterexample reads better as a chart. With the `statechart` skill's scripts to hand, in a
scratch folder outside the repo:

```sh
statechart Reservations.tla --config unlocked.cfg --view <repo>/.claude/skills/verify-reservations/view.mjs --out /tmp/res-chart
```

It draws five states and ten arrows, marks the one that breaks the cap, and writes the numbered bug
path to `report.md`. Set `TLA2TOOLS` to the v1.7.4 jar: newer TLC builds print SANY XML the chart
tool cannot read, and it fails with `Cannot read properties of undefined (reading 'tag')`. That is
why `run.sh` pins the same v1.7.4 jar.

## Reading the result

- `No error has been found` on the first run means the model holds both promises for every
  interleaving up to three listings and one buyer.
- `Invariant NoBuyerOverTwo is violated` on the second run is expected: it is the code with the
  `for update` taken out, and it shows three holds for one buyer. The trace names the steps in the
  model's words — `CheckCap(b1, l1)`, then `InsertHold(b1, l2)` — which is a buyer reading a count
  that is stale by the time the insert lands.
- A pass on the second run is a modeling error, not good news. The model stopped separating the
  code from the code without its lock.
- To read a violation as a picture instead of a trace, use the pstack `/statechart` skill on the
  counterexample. Its commands and paths change between releases, so take none of them from here.

## What it does not cover

- The 12-hour lapse is a constant in the model, not a clock. It checks that an expiry and a confirm
  cannot both win, not that twelve hours is twelve hours.
- The seller's direct **Mark sold** while a hold is live is modelled as always allowed, because the
  product rule says it is.
- The model is of the design, not of the SQL. TLC cannot read C#, so the link to the code is the two
  greps in `run.sh` plus a reviewer opening the file. If a lock or the index moves, the grep fails
  and the model needs reading again.

## Keeping it in step

The verification describes the code at commit `a0c7322`. Files it covers:

- `azbakeya-backend/src/Azbakeya.Infrastructure/Database/ReservationRepository.cs` (the hold
  transaction, the cap under the lock, confirm, release, the sweep)
- `azbakeya-backend/database/migrations/027_reservations.sql` (the table and
  `reservations_one_live_per_listing_uq`)
- `azbakeya-backend/Modules/Azbakeya.Modules.Catalog/ReservationEndpoints.cs` (which call reaches
  which transaction)

When one of those changes, run the check before merging. If it still passes and still fails on the
unlocked variant, move the commit above forward. If the rules themselves changed, change the model
first and watch it fail on the old behaviour, then make the code match.

For a change that landed without a recheck, the pstack `/maintain-formal-verification-skill` skill
brings the verification back in line.

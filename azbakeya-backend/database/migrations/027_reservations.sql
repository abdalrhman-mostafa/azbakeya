-- 027_reservations.sql — a buyer holds a book for a while, so nobody makes a wasted trip.
--
-- catalog.listings.status stays the one answer to "can I buy this?". What it cannot answer is
-- *why* a book is off the shelf: RESERVED already means three different things on this branch, and
-- they end in different ways.
--
--   1. a buyer's hold        — this table, a PENDING row with an expiry. It ends on its own.
--   2. an accepted exchange  — exchange.proposals ACCEPTED for the listing (ExchangeRepository).
--                              It ends when the swap completes or the parties cancel; it never
--                              lapses on a timer.
--   3. the seller's own hold — the dashboard's "Mark reserved": no row anywhere, no expiry. It
--                              ends when the seller says so.
--
-- A sweep that read only the listing status would put a swap-held book back on the shelf, so the
-- sweep reads this table: a row here is the only hold that expires, and the only one it may end.
-- The reservation row is therefore the record of why a listing is held by a buyer, and the
-- repository's hold reader is what names the other two.
--
-- Idempotent: every statement is safe to run a second time.

create table if not exists catalog.reservations (
  id          uuid primary key default core.uuid_v7(),
  listing_id  uuid not null references catalog.listings(id) on delete cascade,
  buyer_id    uuid not null references auth.users(id),
  seller_id   uuid not null references auth.users(id),
  status      text not null default 'PENDING'
              check (status in ('PENDING','CONFIRMED','RELEASED','CANCELLED','EXPIRED','SOLD_ELSEWHERE')),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  ended_at    timestamptz,
  constraint reservations_distinct_users check (buyer_id <> seller_id)
);

-- One live hold per book. This is the race the whole feature exists for: two buyers pressing
-- "reserve" at the same moment must not both win, and this index is what decides it when the row
-- lock on the listing is ever bypassed.
create unique index if not exists reservations_one_live_per_listing_uq
  on catalog.reservations (listing_id) where status = 'PENDING';

-- The buyer's cap counts these rows; the seller's panel reads theirs.
create index if not exists reservations_buyer_live_idx
  on catalog.reservations (buyer_id) where status = 'PENDING';
create index if not exists reservations_seller_idx
  on catalog.reservations (seller_id, status, created_at desc);

-- The sweep's own index: only rows that can still lapse.
create index if not exists reservations_due_idx
  on catalog.reservations (expires_at) where status = 'PENDING';

comment on table catalog.reservations is
  'A temporary hold on one listing by one buyer. PENDING is live; the other five are terminal and kept for history.';
comment on column catalog.reservations.status is
  'PENDING while the hold is live. CONFIRMED the seller sold it to the holder; RELEASED the seller let it go; CANCELLED the holder or the site ended it; EXPIRED the 12 hours ran out; SOLD_ELSEWHERE the seller sold it to someone else while it was held.';

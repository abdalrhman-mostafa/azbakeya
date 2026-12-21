-- A view is a person looking at a listing, not a request arriving.
--
-- The daily counter took every request, so a page refresh, a prefetch or a loop added views and a
-- seller's numbers meant nothing. One row per listing, per day, per viewer is the whole fix: the
-- counter moves only when that row is new, and the row is the evidence a real person was there.

create table if not exists catalog.listing_viewers (
    listing_id uuid not null references catalog.listings (id) on delete cascade,
    day        date not null,
    viewer_key text not null,
    primary key (listing_id, day, viewer_key)
);

comment on table catalog.listing_viewers is
    'Who looked at a listing on a given day, hashed. The daily view counter only moves for a new row.';

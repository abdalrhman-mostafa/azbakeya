-- The shop's short address becomes the shop's own to choose, once.
--
-- It used to be given at the first save and never touched again, which is a fine default and a bad
-- promise: a shop that renames itself, or whose address came out wrong, had no way to fix the thing
-- printed on its wall. The address is still given automatically; the shop can now change it once,
-- and the old one keeps working - a sticker on a door is not something the shop can go round and
-- correct.

alter table auth.bookstore_profiles
  add column if not exists slug_changed_at timestamptz;

comment on column auth.bookstore_profiles.slug_changed_at is
  'When the shop changed its own address. Null until it does; set once, and never again.';

create table if not exists auth.store_slug_history (
  slug       text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  moved_at   timestamptz not null default now()
);

comment on table auth.store_slug_history is
  'Addresses a shop has left behind. /s/{slug} looks here when the address is not current, and the page redirects to the one that is.';

create index if not exists store_slug_history_user_idx on auth.store_slug_history (user_id);

-- 029_bookstore_follows.sql — a reader can follow a shop, and the shop can see how many do.
--
-- This is the smallest real form of the feature: one row says one reader follows one shop, and
-- everything the site shows is read from those rows. Nothing is denormalised onto the store row, so
-- a count can never drift from the follows it is counting, and unfollowing deletes the row rather
-- than leaving a flag behind.
--
-- Only a shop can be followed: the reference is to auth.bookstore_profiles, not to auth.users, so a
-- row for an individual seller cannot exist even if an endpoint were to ask for one. A profile that
-- is deleted takes its follows with it, and so does a deleted account on either side.
--
-- Nothing else reads this table yet. There is no feed of a shop's new books and no notice when one
-- lists: the button and the number are what was asked for, and both are real.
--
-- Idempotent: every statement is safe to run a second time.

create table if not exists auth.bookstore_follows (
  bookstore_id uuid not null references auth.bookstore_profiles(user_id) on delete cascade,
  follower_id  uuid not null references auth.users(id) on delete cascade,
  created_at   timestamptz not null default now(),

  -- One row per reader per shop. This is the whole idempotency of the feature: following twice is
  -- the same row, and the insert that follows it says "do nothing" rather than failing.
  constraint bookstore_follows_pkey primary key (bookstore_id, follower_id),

  -- A shop cannot follow itself, which would otherwise put a store at the top of its own list and
  -- make the count mean two different things. The API refuses it first; this is the backstop.
  constraint bookstore_follows_not_self check (bookstore_id <> follower_id)
);

-- The count on the shop's page: "how many follow this shop" is a scan of one shop's rows, and the
-- primary key's leading column is the shop, so this is the index that answers it.
create index if not exists bookstore_follows_bookstore_idx
  on auth.bookstore_follows (bookstore_id);

-- The other direction: a reader's own follows, and the delete that runs when an account is removed.
-- Nothing lists a reader's follows yet; without this index that read would scan every follow on the
-- site, and the cascade from auth.users would too.
create index if not exists bookstore_follows_follower_idx
  on auth.bookstore_follows (follower_id, created_at desc);

comment on table auth.bookstore_follows is
  'One reader following one shop. The row is the follow: deleting it is unfollowing, and the count on the shop page is the number of rows for that shop.';
comment on column auth.bookstore_follows.bookstore_id is
  'The followed shop, as auth.bookstore_profiles.user_id. An account without a store profile cannot be followed.';
comment on column auth.bookstore_follows.follower_id is
  'The reader who follows. Never equal to bookstore_id: a shop does not follow itself.';
comment on column auth.bookstore_follows.created_at is
  'When the reader started following. Kept when the row survives, so a shop can later order its followers by how long they have been there.';

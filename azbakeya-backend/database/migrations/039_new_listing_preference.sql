-- 039_new_listing_preference.sql
--
-- One more switch in notifications.preferences: whether a reader hears about a new book from a
-- shop they follow.
--
-- It is its own switch rather than a reuse of the in-app one, because it is the one notice a reader
-- can get without anyone acting towards them: following a shop is what asks for it, and unfollowing
-- is what stops it. A reader who wants the bell for messages but not for every book a shop adds
-- turns this one off and keeps the other.
--
-- On by default, like the in-app switch: following a shop is already the choice, and a switch that
-- starts off would make the follow button look like it did nothing.
--
-- Idempotent.

alter table notifications.preferences
  add column if not exists new_listing_enabled boolean not null default true;

comment on column notifications.preferences.new_listing_enabled is
  'Whether a new book from a followed shop reaches this reader. Defaults to on: the follow is the choice.';

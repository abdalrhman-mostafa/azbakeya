-- 004_listing_publisher.sql
-- A listing keeps the publisher of its edition. The ISBN lookup fills it at sell time
-- (Google Books / Open Library), and the card shows it under the author. Nullable: a seller
-- who types everything by hand has no publisher, and nothing should break.
--
-- cover_url already exists on catalog.listings (001) and is what the real cover image is
-- stored in; the sell flow now writes it from the ISBN lookup.

alter table catalog.listings add column if not exists publisher text;

comment on column catalog.listings.publisher is
  'Publisher as printed on the copy. Filled from the ISBN lookup when available, otherwise typed or null.';

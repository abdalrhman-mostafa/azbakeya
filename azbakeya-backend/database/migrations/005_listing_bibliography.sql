-- 005_listing_bibliography.sql
-- The listing detail is a spread with a ruled bibliographic block, so a listing has to carry the
-- facts that block prints: the edition of the copy and how many pages it has. Both are nullable:
-- a seller who types nothing still has a listing, and the block says "Not stated".
--
-- Two more columns come with it:
--   catalog_no       the folio the detail page prints as "No. 0142". A sequence, backfilled in
--                    created_at order, so the number is stable for the life of the listing.
--   cover_plate_tone the warm plate tone behind every cover, derived from the condition. It is a
--                    generated column, so the tone cannot drift from the condition it describes.
--
-- Idempotent: every statement is safe to run a second time.

alter table catalog.listings add column if not exists edition text;
alter table catalog.listings add column if not exists page_count int;
alter table catalog.listings add column if not exists catalog_no bigint;

comment on column catalog.listings.edition is
  'The edition as printed on the copy ("2nd edition, 2019"). Typed by the seller, nullable.';
comment on column catalog.listings.page_count is
  'Pages in the copy. Typed by the seller, nullable.';
comment on column catalog.listings.catalog_no is
  'The catalogue number: the folio the listing detail prints. Assigned once, never reused.';

-- the folio sequence, and a stable number for every listing that already exists
create sequence if not exists catalog.listing_no_seq;

update catalog.listings l
   set catalog_no = ordered.rn
  from (
        select id, row_number() over (order by created_at, id) as rn
          from catalog.listings
         where catalog_no is null
       ) ordered
 where l.id = ordered.id;

do $$
declare
  max_no bigint;
begin
  select coalesce(max(catalog_no), 0) into max_no from catalog.listings;
  if max_no = 0 then
    perform setval('catalog.listing_no_seq', 1, false);
  else
    perform setval('catalog.listing_no_seq', max_no, true);
  end if;
end $$;

alter table catalog.listings alter column catalog_no set default nextval('catalog.listing_no_seq');
alter table catalog.listings alter column catalog_no set not null;

create unique index if not exists listings_catalog_no_uq on catalog.listings (catalog_no);

-- a page count is either absent or a real count
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'listings_page_count_range'
  ) then
    alter table catalog.listings
      add constraint listings_page_count_range
      check (page_count is null or (page_count between 1 and 20000));
  end if;
end $$;

-- the plate tone follows the condition, in the database, so every surface agrees
alter table catalog.listings add column if not exists cover_plate_tone text
  generated always as (
    case condition
      when 'NEW' then 'new'
      when 'LIKE_NEW' then 'like-new'
      when 'GOOD' then 'good'
      when 'ACCEPTABLE' then 'acceptable'
      else 'good'
    end
  ) stored;

comment on column catalog.listings.cover_plate_tone is
  'The warm plate tone behind a cover, derived from the condition. Generated: do not write it.';

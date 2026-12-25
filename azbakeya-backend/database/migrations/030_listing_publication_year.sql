-- 030_listing_publication_year.sql
-- A listing carries the year its edition was printed, so the catalogue can be ordered by it and the
-- bibliographic block can print it. It is the edition's year, not the work's: a 2019 printing of a
-- 1959 novel is a 2019 book.
--
-- Nullable on purpose. A seller who does not know the year still lists the book, and the form leaves
-- the field empty rather than guessing. An unknown year is not 0 and not this year.
--
-- Filled from three places that already know it, and never invented:
--   * the ISBN lookup at sell time (Google Books / Open Library, through the form);
--   * the edition a listing points at, inherited on create when the request names none;
--   * the backfill below, for the listings that existed before this column.
--
-- Idempotent: every statement is safe to run a second time.

alter table catalog.listings add column if not exists publication_year smallint;

comment on column catalog.listings.publication_year is
  'The year this edition was printed. Nullable: an unknown year is a real answer, not 0 and not now().';

-- The edition's own year, for a listing that already points at one. A listing with no edition, or an
-- edition with no year, keeps a null: nothing here is derived from a guess.
update catalog.listings l
   set publication_year = e.publication_year
  from catalog.book_editions e
 where e.id = l.book_edition_id
   and l.publication_year is null
   and e.publication_year is not null;

-- A year is either absent or a plausible printing year. The API refuses the same range with a field
-- message; this is the backstop for a write that skips the API.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'listings_publication_year_range'
  ) then
    alter table catalog.listings
      add constraint listings_publication_year_range
      check (publication_year is null or (publication_year between 1500 and 2100));
  end if;
end $$;

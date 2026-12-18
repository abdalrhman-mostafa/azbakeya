-- 008_genres_and_bulk_import.sql
-- Two changes that belong together: a genre list a real book market can use, and the columns the
-- bulk sheet import needs.
--
-- 1. GENRES. The first seed had 12 broad categories and no home for fantasy, science fiction or
--    horror, which is most of what a used-book shop actually sells. Seventeen more are added here,
--    each with its Arabic name. Nothing is removed or renamed: every genre id a listing already
--    points at still exists, so no listing is orphaned and no data is rewritten.
--
--    The ids are fixed explicitly (13 and up) rather than left to the identity sequence, because the
--    frontend resolves a genre name to an id and back. `overriding system value` writes the id we
--    choose; the sequence is then moved past the highest id so the next identity insert is safe.
--
-- 2. BULK IMPORT. A row in a sheet can name the shop branch it belongs to, so a listing can carry
--    one. Nullable: an individual seller has no branches, and every existing listing stays valid.
--
-- Idempotent: every statement is safe to run a second time.

-- ------------------------------------------------------------------ genres
insert into catalog.genres (id, slug, name_en, name_ar) overriding system value
values
  (13, 'fantasy',           'Fantasy',              'فانتازيا'),
  (14, 'science-fiction',   'Science Fiction',      'خيال علمي'),
  (15, 'horror',            'Horror',               'رعب'),
  (16, 'mystery-thriller',  'Mystery & Thriller',   'غموض وإثارة'),
  (17, 'romance',           'Romance',              'رومانسية'),
  (18, 'biography',         'Biography & Memoir',   'سيرة ذاتية'),
  (19, 'philosophy',        'Philosophy',           'فلسفة'),
  (20, 'business-economics','Business & Economics', 'أعمال واقتصاد'),
  (21, 'art-design',        'Art & Design',         'فنون وتصميم'),
  (22, 'travel',            'Travel',               'رحلات'),
  (23, 'cooking',           'Cooking & Food',       'طبخ وطعام'),
  (24, 'health-medicine',   'Health & Medicine',    'صحة وطب'),
  (25, 'law',               'Law',                  'قانون'),
  (26, 'languages',         'Languages & Dictionaries', 'لغات ومعاجم'),
  (27, 'sports',            'Sports',               'رياضة'),
  (28, 'politics',          'Politics',             'سياسة'),
  (29, 'reference',         'Reference',            'مراجع')
on conflict (slug) do nothing;

-- The identity sequence must not hand out an id that was just written by hand.
do $$
declare
  highest bigint;
begin
  select coalesce(max(id), 0) into highest from catalog.genres;
  if highest > 0 then
    perform setval(pg_get_serial_sequence('catalog.genres', 'id')::regclass, highest, true);
  end if;
end $$;

comment on column catalog.genres.name_ar is
  'The Arabic name a seller sees in the picker and a buyer sees in the filter.';

-- ------------------------------------------------------------------ branches on a listing
alter table catalog.listings
  add column if not exists branch_id uuid references auth.bookstore_branches(id);

create index if not exists listings_branch_idx
  on catalog.listings (branch_id) where branch_id is not null;

comment on column catalog.listings.branch_id is
  'The shop branch a listing belongs to, when the seller named one (bulk import, bookstores only).';

-- ------------------------------------------------------------------ the import record
-- catalog.bulk_import_jobs already exists from 001. A sheet is now uploaded by any seller, not only
-- a bookstore, and the file itself never leaves the browser, so file_url has to accept "no file"
-- and the account type has to be recorded.
alter table catalog.bulk_import_jobs alter column file_url drop not null;
alter table catalog.bulk_import_jobs add column if not exists account_type text;
alter table catalog.bulk_import_jobs add column if not exists row_count int not null default 0;

comment on column catalog.bulk_import_jobs.bookstore_user_id is
  'The account that imported the sheet. Any seller type, despite the column name from 001.';
comment on column catalog.bulk_import_jobs.file_url is
  'Null: the sheet is parsed in the browser and never uploaded, so no file is stored.';

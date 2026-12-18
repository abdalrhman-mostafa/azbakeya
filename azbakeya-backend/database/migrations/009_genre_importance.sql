-- 009_genre_importance.sql
-- One change: the order the taxonomy is presented in becomes a property of the data.
--
-- The browse filter used to rank genres by how many listings each held, which is a measure of the
-- stock on a given afternoon, not of what the shop wants to put in front of a buyer: the first
-- thing a visitor saw changed with every listing sold, and a category that happened to be empty
-- dropped out of sight. The order below is the editorial one, and it lives on the genre row so the
-- frontend reads it from the API instead of keeping its own copy.
--
-- importance_rank is a plain smallint, 1 is shown first. Every genre the taxonomy has today gets a
-- rank here. A genre added later without one takes the default 1000, so it sorts after the ranked
-- list rather than silently landing in the middle of it.
--
-- Nothing is renamed and no id changes: every listing keeps pointing at the genre it had, and the
-- slugs the frontend resolves names through are untouched.
--
-- Idempotent: the update is keyed on slug and rewrites the same numbers, and the column, the
-- default, the check and the comment are all guarded.

alter table catalog.genres add column if not exists importance_rank smallint;

-- The fiction sub-genres lead, because that is most of what a used-book market sells.
update catalog.genres as genre
   set importance_rank = ranked.weight
  from (values
    ('fiction',            1),
    ('fantasy',            2),
    ('science-fiction',    3),
    ('horror',             4),
    ('mystery-thriller',   5),
    ('romance',            6),
    ('comics',             7),
    ('poetry-literature',  8),
    ('children',           9),
    ('non-fiction',       10),
    ('academic',          11),
    ('school',            12),
    ('religion',          13),
    ('history',           14),
    ('self-development',  15),
    ('biography',         16),
    ('business-economics',17),
    ('philosophy',        18),
    ('law',               19),
    ('art-design',        20),
    ('languages',         21),
    ('reference',         22),
    ('travel',            23),
    ('cooking',           24),
    ('health-medicine',   25),
    ('sports',            26),
    ('politics',          27),
    -- Not in the editorial list that set the order above, but a real category a shop sells.
    -- Parked at the end of the ranked list rather than dropped or left unranked.
    ('science-tech',      28),
    ('other',             29)
  ) as ranked(slug, weight)
 where genre.slug = ranked.slug;

-- Any genre the list above does not name keeps a place at the end instead of a null that would
-- sort first in Postgres.
update catalog.genres set importance_rank = 1000 where importance_rank is null;

alter table catalog.genres alter column importance_rank set default 1000;
alter table catalog.genres alter column importance_rank set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'genres_importance_rank_positive') then
    alter table catalog.genres
      add constraint genres_importance_rank_positive check (importance_rank > 0);
  end if;
end $$;

comment on column catalog.genres.importance_rank is
  'Editorial order of the taxonomy: 1 is shown first in the browse filter and the category strip. Edit the numbers here to change the order; the API and the site read it, nothing hardcodes it.';

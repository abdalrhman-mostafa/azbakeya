-- A store gets a short address of its own: azbakeya.com/s/مكتبة-الأزبكية. It has to be short enough
-- to read off a printed sticker and type by hand, so it comes from the store's own name with the
-- punctuation and the doubled spaces taken out.
--
-- Assigned once, at the store's first save, and never changed afterwards: a shop that renames itself
-- keeps the address that is already printed on its wall. Uniqueness is enforced here rather than in
-- application code, so two shops that save at the same moment cannot both take the same slug.

alter table auth.bookstore_profiles add column if not exists slug text;

-- Arabic letters survive this because they are neither space nor punctuation; what it removes is
-- quotes, brackets, commas, full stops and the like, which have no place in an address.
create or replace function auth.store_slug(input text) returns text
language sql immutable as $$
  select trim(both '-' from
           regexp_replace(
             regexp_replace(lower(coalesce(input, '')), '[[:space:][:punct:]]+', '-', 'g'),
             '-+', '-', 'g'));
$$;

-- The stores that already exist get theirs now, in the order they were created, with a numeric
-- suffix for a name that is already taken. A name that slugifies to nothing falls back to its id,
-- which is ugly but never empty and never collides.
do $$
declare
  store record;
  base text;
  candidate text;
  n int;
begin
  for store in
    select user_id, store_name from auth.bookstore_profiles where slug is null order by created_at, user_id
  loop
    base := auth.store_slug(store.store_name);
    if base = '' then
      base := 'store-' || left(replace(store.user_id::text, '-', ''), 8);
    end if;
    candidate := base;
    n := 1;
    while exists (select 1 from auth.bookstore_profiles where slug = candidate) loop
      n := n + 1;
      candidate := base || '-' || n;
    end loop;
    update auth.bookstore_profiles set slug = candidate where user_id = store.user_id;
  end loop;
end $$;

create unique index if not exists bookstore_profiles_slug_key
  on auth.bookstore_profiles (slug) where slug is not null;

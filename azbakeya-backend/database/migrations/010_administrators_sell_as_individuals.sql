-- 010_administrators_sell_as_individuals.sql
--
-- An administrator can publish a listing, and what they publish is an ordinary individual listing.
--
-- catalog.listings keeps two denormalized columns, seller_id and seller_type, and a composite
-- foreign key held the second one to the account row: seller_type had to equal
-- auth.users.account_type. That is what broke selling on promotion - an administrator's account_type
-- is ADMIN, which is not a seller type the storefront knows, so there was no value the row could
-- legally take and the API refused before it ever got that far.
--
-- The thing the key should follow is not "what role does this account have" but "how does this
-- account sell", and the two differ for exactly one account type. That is now a generated column on
-- auth.users: BOOKSTORE for a shop, INDIVIDUAL for everyone else, administrators included. The
-- foreign key follows it, so the denormalized copy still cannot drift from the account row, and the
-- storefront never learns that a seller is also a moderator.
--
-- Existing rows need no repair. Every listing's seller_type already equals its seller's
-- account_type, and selling_type equals account_type for every type except ADMIN, which could not
-- have listed anything: the new key is strictly looser than the old one.
--
-- Idempotent: the column, the unique constraint and the foreign key are each guarded, and the old
-- constraint is dropped by name with if exists.

alter table auth.users add column if not exists selling_type text
  generated always as (case when account_type = 'BOOKSTORE' then 'BOOKSTORE' else 'INDIVIDUAL' end) stored;

comment on column auth.users.selling_type is
  'How this account sells: BOOKSTORE for a shop, INDIVIDUAL for everyone else, administrators included. Generated from account_type; the listings foreign key follows it.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'users_id_selling_type_uq') then
    alter table auth.users add constraint users_id_selling_type_uq unique (id, selling_type);
  end if;
end $$;

alter table catalog.listings drop constraint if exists listings_seller_type_fk;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'listings_seller_fk') then
    alter table catalog.listings
      add constraint listings_seller_fk foreign key (seller_id, seller_type)
      references auth.users (id, selling_type) on update cascade;
  end if;
end $$;

-- The listing cap is gone from the product: anyone who signs up can list without a limit from the
-- first day. The two columns that held the number are kept rather than dropped, because dropping a
-- column cannot be undone and the plans they belong to are still in the table. Nothing reads them:
-- the query that resolved "this account's own override, then its plan, then the free ceiling" is
-- deleted, and the two endpoints that called it (the sell form's limits read and the store page's
-- cap) no longer ask. If a plan tier ever comes back, the numbers are still here; if it never does,
-- a column nothing reads costs nothing.

comment on column auth.bookstore_profiles.listing_cap is
  'Unused since 24 December 2026. The listing cap was removed from the product; nothing reads this. Kept so a plan tier can be restored without losing data.';

comment on column ads.plans.listing_cap is
  'Unused since 24 December 2026. The listing cap was removed from the product; nothing reads this. Kept so a plan tier can be restored without losing data.';

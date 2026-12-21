-- 014_google_onboarding.sql
--
-- A Google sign-in creates an account in one click and the person never sees the rest of the form:
-- no phone, no governorate, no district, and no terms. Those fields are not decoration. The contact
-- endpoint falls back from a listing's own number to the account's, so a seller with neither cannot
-- be reached from their own listing at all, and the sell form has no home district to start from.
--
-- This column is how the account remembers whether that part is done:
--
--   onboarding_completed_at is null   never asked, or asked and answered "later"
--   onboarding_completed_at is set    finished, or explicitly skipped
--
-- Everyone who came through the email form already answered all of it, so the backfill marks them
-- done. An account that is missing a phone or a district keeps null and is asked once on its next
-- sign-in, which is exactly what an account created by Google before this migration looks like.
--
-- Idempotent: the column is guarded and the backfill only touches rows that are still null.

alter table auth.users add column if not exists onboarding_completed_at timestamptz;

update auth.users
   set onboarding_completed_at = created_at
 where onboarding_completed_at is null
   and phone is not null
   and district_id is not null;

comment on column auth.users.onboarding_completed_at is
  'When the person finished, or skipped, the registration details a Google sign-in never asks for.';

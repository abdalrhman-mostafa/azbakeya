-- 023_constraints_and_outbox_status.sql
--
-- Batch 4 constraint hardening and explicit outbox skipped state:
--   1. core.outbox_events: add explicit status ('PENDING','PROCESSED','SKIPPED'),
--      skipped_at timestamp, and optional idempotency_key with partial unique index.
--      Update core.run_housekeeping() to retain skipped rows for 7 days then prune.
--   2. Missing non-negative / range checks on prices, spend, counters, and sort orders.
--   3. Missing date-order check on ads.subscriptions (ends_at > starts_at).
--   4. Missing account_type check on catalog.bulk_import_jobs.
--   5. Prevent duplicate image_url rows for the same listing in catalog.listing_photos.
--
-- Idempotent: every statement is safe to run a second time.

-- ------------------------------------------------------------------ 1. outbox status + idempotency
alter table core.outbox_events
  add column if not exists status text not null default 'PENDING';

alter table core.outbox_events
  add column if not exists skipped_at timestamptz;

alter table core.outbox_events
  add column if not exists idempotency_key text;

update core.outbox_events
   set status = 'PROCESSED'
 where status = 'PENDING'
   and processed_at is not null;

alter table core.outbox_events drop constraint if exists outbox_events_status_check;
alter table core.outbox_events add constraint outbox_events_status_check
  check (status in ('PENDING', 'PROCESSED', 'SKIPPED'));

create index if not exists outbox_pending_status_idx
  on core.outbox_events (id) where status = 'PENDING';

create unique index if not exists outbox_events_idempotency_key_uq
  on core.outbox_events (idempotency_key) where idempotency_key is not null;

comment on column core.outbox_events.status is
  'PENDING while waiting for worker, PROCESSED when handled, SKIPPED when no delivery handler exists (processed_at remains NULL).';
comment on column core.outbox_events.idempotency_key is
  'Optional caller-supplied key ensuring an event is enqueued at most once.';

create or replace function core.run_housekeeping() returns table(task text, deleted bigint)
language plpgsql as $$
declare n bigint;
begin
  delete from core.outbox_events
   where processed_at < now() - interval '7 days'
      or (status = 'SKIPPED' and skipped_at < now() - interval '7 days');
  get diagnostics n = row_count; task := 'outbox_events'; deleted := n; return next;

  delete from auth.otp_codes where created_at < now() - interval '1 day';
  get diagnostics n = row_count; task := 'otp_codes'; deleted := n; return next;

  delete from auth.user_sessions
   where expires_at < now() - interval '7 days' or revoked_at < now() - interval '7 days';
  get diagnostics n = row_count; task := 'user_sessions'; deleted := n; return next;

  delete from auth.email_tokens
   where expires_at < now() - interval '1 day' or consumed_at < now() - interval '1 day';
  get diagnostics n = row_count; task := 'email_tokens'; deleted := n; return next;

  delete from auth.oauth_states
   where expires_at < now() - interval '1 day' or consumed_at < now() - interval '1 day';
  get diagnostics n = row_count; task := 'oauth_states'; deleted := n; return next;
end $$;

-- ------------------------------------------------------------------ 2. ads constraints
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'plans_price_non_negative') then
    alter table ads.plans add constraint plans_price_non_negative check (price_egp >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'campaigns_spent_non_negative') then
    alter table ads.campaigns add constraint campaigns_spent_non_negative check (spent_egp >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'subscriptions_dates') then
    alter table ads.subscriptions add constraint subscriptions_dates check (ends_at > starts_at);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'campaign_daily_stats_non_negative') then
    alter table ads.campaign_daily_stats
      add constraint campaign_daily_stats_non_negative check (impressions >= 0 and clicks >= 0);
  end if;
end $$;

-- ------------------------------------------------------------------ 3. catalog & chat constraints
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'listing_daily_views_non_negative') then
    alter table catalog.listing_daily_views
      add constraint listing_daily_views_non_negative check (views >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'listing_photos_sort_order_non_negative') then
    alter table catalog.listing_photos
      add constraint listing_photos_sort_order_non_negative check (sort_order >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'bulk_import_jobs_counts_non_negative') then
    alter table catalog.bulk_import_jobs
      add constraint bulk_import_jobs_counts_non_negative
      check (total_rows >= 0 and imported_count >= 0 and failed_count >= 0 and row_count >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'bulk_import_jobs_account_type_check') then
    alter table catalog.bulk_import_jobs
      add constraint bulk_import_jobs_account_type_check
      check (account_type is null or account_type in ('INDIVIDUAL', 'BOOKSTORE', 'ADMIN'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'conversations_unread_non_negative') then
    alter table chat.conversations
      add constraint conversations_unread_non_negative check (buyer_unread >= 0 and seller_unread >= 0);
  end if;
end $$;

-- Remove exact duplicate photo rows (keep earliest id) before creating the unique index.
delete from catalog.listing_photos a
 using catalog.listing_photos b
 where a.listing_id = b.listing_id
   and a.image_url = b.image_url
   and a.id > b.id;

create unique index if not exists listing_photos_listing_url_uq
  on catalog.listing_photos (listing_id, image_url);

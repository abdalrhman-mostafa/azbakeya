-- =====================================================================
-- BookMarket 001_initial_schema.sql  (PostgreSQL 16+)
-- Executed by DbUp inside ONE transaction, so there is no BEGIN/COMMIT here.
-- Requires a UTF-8, non-"C" locale (Arabic tokenization). A self-check at the end
-- fails the migration with a clear message if the database locale is unsuitable.
-- Pre-launch you may still edit this file; once any shared environment has run it,
-- treat it as immutable and add 002_*.sql instead.
-- =====================================================================

create schema if not exists core;
create schema if not exists auth;
create schema if not exists catalog;
create schema if not exists chat;
create schema if not exists exchange;
create schema if not exists moderation;
create schema if not exists ads;
create schema if not exists notifications;

-- =====================================================================
-- 0. CORE: shared helpers
-- =====================================================================

-- Time-ordered UUIDs (v7). On PostgreSQL 18+ you may swap the default for native uuidv7().
create or replace function core.uuid_v7() returns uuid
language sql volatile parallel safe as $$
  select encode(
    set_bit(
      set_bit(
        overlay(uuid_send(gen_random_uuid())
                placing substring(int8send((extract(epoch from clock_timestamp()) * 1000)::bigint) from 3)
                from 1 for 6),
        52, 1),
      53, 1),
    'hex')::uuid;
$$;

-- Arabic/English/French search normalization.
-- أإآٱ -> ا | ة -> ه | ى -> ي | ؤ -> و | ئ -> ي | strip diacritics + tatweel | Arabic/Persian digits -> 0-9 | lowercase
-- The app MUST apply identical rules if it ever pre-normalizes text.
create or replace function core.normalize_ar(t text) returns text
language sql immutable parallel safe strict as $$
  select lower(
    regexp_replace(
      translate(t,
        'أإآٱةىؤئ٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
        'ااااهيوي01234567890123456789'),
      U&'[\064B-\065F\0670\0640]', '', 'g')
  );
$$;

-- Safe prefix-search builder: strips punctuation, max 8 tokens, never raises a tsquery syntax error.
-- Returns NULL when the input has no searchable tokens (the caller should then skip the text filter).
create or replace function core.to_prefix_tsquery(q text) returns tsquery
language sql stable parallel safe as $$
  select to_tsquery('simple', string_agg(tok || ':*', ' & '))
  from (
    select tok
    from regexp_split_to_table(core.normalize_ar(coalesce(q, '')), '[^[:alnum:]]+') as tok
    where tok <> ''
    limit 8
  ) s
  having count(*) > 0
$$;

create or replace function core.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Outbox: modules publish events here in the same transaction as their data change.
-- Worker polls: select ... where processed_at is null order by id for update skip locked limit 100;
create table core.outbox_events (
  id             uuid primary key default core.uuid_v7(),
  event_type     text not null,
  aggregate_type text not null,
  aggregate_id   uuid,
  payload        jsonb not null default '{}',
  created_at     timestamptz not null default now(),
  processed_at   timestamptz
);
create index outbox_pending_idx on core.outbox_events (id) where processed_at is null;

-- =====================================================================
-- 1. AUTH
-- =====================================================================

create table auth.governorates (
  id      smallint generated always as identity primary key,
  name_en text not null unique,
  name_ar text not null unique
);

create table auth.districts (
  id              smallint generated always as identity primary key,
  governorate_id  smallint not null references auth.governorates(id),
  name_en         text not null,
  name_ar         text not null,
  constraint districts_gov_name_en_uq unique (governorate_id, name_en),
  constraint districts_gov_name_ar_uq unique (governorate_id, name_ar),
  constraint districts_id_gov_uq      unique (id, governorate_id)       -- target of the listings composite FK
);

create table auth.users (
  id                  uuid primary key default core.uuid_v7(),
  full_name           text not null,
  email               text,
  phone               text unique,
  password_hash       text,                       -- null for OTP/OAuth-only accounts
  account_type        text not null check (account_type in ('INDIVIDUAL','BOOKSTORE','ADMIN')),
  account_status      text not null default 'ACTIVE'
                      check (account_status in ('ACTIVE','PENDING_VERIFICATION','SUSPENDED','BANNED')),
  district_id         smallint references auth.districts(id),
  avatar_url          text,
  whatsapp_number     text,
  facebook_url        text,
  email_verified_at   timestamptz,
  phone_verified_at   timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint users_id_type_uq unique (id, account_type)                 -- target of the listings composite FK
);
create unique index users_email_uq on auth.users (lower(email));

create table auth.oauth_identities (
  provider          text not null check (provider in ('GOOGLE','FACEBOOK')),
  provider_user_id  text not null,
  user_id           uuid not null references auth.users(id) on delete cascade,
  created_at        timestamptz not null default now(),
  primary key (provider, provider_user_id)
);
create index oauth_identities_user_idx on auth.oauth_identities (user_id);

create table auth.otp_codes (
  id           uuid primary key default core.uuid_v7(),
  phone        text not null,
  code_hash    text not null,
  purpose      text not null check (purpose in ('LOGIN','REGISTER','RESET')),
  attempts     smallint not null default 0,
  expires_at   timestamptz not null,
  consumed_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index otp_codes_phone_idx on auth.otp_codes (phone, created_at desc);

create table auth.user_sessions (
  id                  uuid primary key default core.uuid_v7(),
  user_id             uuid not null references auth.users(id) on delete cascade,
  refresh_token_hash  text not null unique,
  user_agent          text,
  ip_address          inet,
  expires_at          timestamptz not null,
  revoked_at          timestamptz,
  created_at          timestamptz not null default now()
);
create index user_sessions_user_idx   on auth.user_sessions (user_id);
create index user_sessions_expiry_idx on auth.user_sessions (expires_at);

create table auth.bookstore_profiles (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  store_name     text not null,
  bio            text,
  listing_cap    int,                      -- null = unlimited (set from the active plan)
  verified_at    timestamptz,
  verified_by    uuid references auth.users(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table auth.bookstore_branches (
  id              uuid primary key default core.uuid_v7(),
  store_user_id   uuid not null references auth.bookstore_profiles(user_id) on delete cascade,
  label           text,
  street_address  text not null,
  district_id     smallint references auth.districts(id),
  lat             numeric(9,6),
  lng             numeric(9,6),
  phone           text,
  working_hours   jsonb,
  is_main         boolean not null default false
);
create index bookstore_branches_store_idx on auth.bookstore_branches (store_user_id);

-- =====================================================================
-- 2. CATALOG
-- =====================================================================

create table catalog.genres (
  id       smallint generated always as identity primary key,
  slug     text not null unique,
  name_en  text not null,
  name_ar  text not null
);

create table catalog.authors (
  id               uuid primary key default core.uuid_v7(),
  name_en          text,
  name_ar          text,
  name_normalized  text not null
);
create index authors_name_idx on catalog.authors (name_normalized);

create table catalog.master_books (
  id                uuid primary key default core.uuid_v7(),
  title_en          text,
  title_ar          text,
  title_normalized  text not null,
  genre_id          smallint references catalog.genres(id),
  description       text,
  created_at        timestamptz not null default now()
);

create table catalog.book_authors (
  master_book_id  uuid not null references catalog.master_books(id) on delete cascade,
  author_id       uuid not null references catalog.authors(id),
  author_role     text not null default 'AUTHOR'
                  check (author_role in ('AUTHOR','CO_AUTHOR','TRANSLATOR','EDITOR')),
  sort_order      smallint not null default 1,
  primary key (master_book_id, author_id)
);
create index book_authors_author_idx on catalog.book_authors (author_id);

-- Doubles as your own ISBN cache: every newly scanned/entered ISBN is saved here.
create table catalog.book_editions (
  id                uuid primary key default core.uuid_v7(),
  master_book_id    uuid not null references catalog.master_books(id) on delete cascade,
  isbn_13           text check (isbn_13 ~ '^[0-9]{13}$'),
  publisher         text,
  language          text not null check (language in ('ar','en','fr','de','other')),
  publication_year  smallint,
  cover_format      text check (cover_format in ('PAPERBACK','HARDCOVER','POCKET')),
  cover_image_url   text,
  source            text not null default 'USER'
                    check (source in ('GOOGLE_BOOKS','OPEN_LIBRARY','USER','BULK')),
  created_at        timestamptz not null default now()
);
create unique index book_editions_isbn_uq on catalog.book_editions (isbn_13) where isbn_13 is not null;
create index book_editions_master_idx on catalog.book_editions (master_book_id);

-- Denormalized on purpose: cards and filters need ZERO joins.
-- Two composite FKs stop the denormalized columns from drifting out of sync.
create table catalog.listings (
  id               uuid primary key default core.uuid_v7(),
  seller_id        uuid not null,
  seller_type      text not null check (seller_type in ('INDIVIDUAL','BOOKSTORE')),
  book_edition_id  uuid references catalog.book_editions(id),
  title            text not null,
  author_text      text,
  isbn_13          text,
  language         text not null default 'ar' check (language in ('ar','en','fr','de','other')),
  genre_id         smallint not null references catalog.genres(id),
  governorate_id   smallint not null,
  district_id      smallint not null,
  listing_type     text not null check (listing_type in ('SALE','EXCHANGE','BOTH')),
  condition        text not null check (condition in ('NEW','LIKE_NEW','GOOD','ACCEPTABLE')),
  description      text,
  price_egp        numeric(10,2) check (price_egp >= 0),
  quantity         int not null default 1 check (quantity >= 0),
  cover_url        text,
  source_method    text not null check (source_method in ('PHOTO_MANUAL','ISBN_SCAN','EXCEL_IMPORT')),
  status           text not null default 'ACTIVE'
                   check (status in ('DRAFT','ACTIVE','RESERVED','SOLD','EXCHANGED','HIDDEN_UNDER_REVIEW','EXPIRED')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  expires_at       timestamptz,
  sold_at          timestamptz,
  search_vector    tsvector generated always as (
                     to_tsvector('simple',
                       core.normalize_ar(title || ' ' || coalesce(author_text, '') || ' ' || coalesce(isbn_13, '')))
                   ) stored,
  constraint listings_price_required   check (listing_type = 'EXCHANGE' or price_egp is not null),
  constraint listings_active_has_stock check (status <> 'ACTIVE' or quantity > 0),
  constraint listings_district_gov_fk  foreign key (district_id, governorate_id)
                                       references auth.districts (id, governorate_id),
  constraint listings_seller_type_fk   foreign key (seller_id, seller_type)
                                       references auth.users (id, account_type) on update cascade
);

create index listings_active_latest_idx      on catalog.listings (created_at desc) where status = 'ACTIVE';
create index listings_active_gov_genre_idx   on catalog.listings (governorate_id, genre_id, created_at desc) where status = 'ACTIVE';
create index listings_active_genre_price_idx on catalog.listings (genre_id, price_egp) where status = 'ACTIVE';
create index listings_active_district_idx    on catalog.listings (district_id, created_at desc) where status = 'ACTIVE';
create index listings_search_gin             on catalog.listings using gin (search_vector) where status = 'ACTIVE';
create index listings_active_isbn_idx        on catalog.listings (isbn_13) where isbn_13 is not null and status = 'ACTIVE';
create index listings_seller_idx             on catalog.listings (seller_id, status, created_at desc);
create index listings_expiry_idx             on catalog.listings (expires_at) where status = 'ACTIVE' and expires_at is not null;
-- Optional later (typo-tolerant search; needs: create extension pg_trgm):
-- create index listings_title_trgm on catalog.listings using gin (core.normalize_ar(title) gin_trgm_ops) where status = 'ACTIVE';

create table catalog.listing_photos (
  id          uuid primary key default core.uuid_v7(),
  listing_id  uuid not null references catalog.listings(id) on delete cascade,
  image_url   text not null,
  sort_order  smallint not null default 1
);
create index listing_photos_listing_idx on catalog.listing_photos (listing_id, sort_order);

create table catalog.favorites (
  user_id     uuid not null references auth.users(id) on delete cascade,
  listing_id  uuid not null references catalog.listings(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, listing_id)
);
create index favorites_listing_idx on catalog.favorites (listing_id);

-- One upserted row per listing per day. The app batches increments in memory and flushes ~once a minute.
create table catalog.listing_daily_views (
  listing_id  uuid not null references catalog.listings(id) on delete cascade,
  day         date not null,
  views       int not null default 0,
  primary key (listing_id, day)
);

create table catalog.bulk_import_jobs (
  id                uuid primary key default core.uuid_v7(),
  bookstore_user_id uuid not null references auth.users(id),
  file_url          text not null,
  status            text not null default 'PENDING'
                    check (status in ('PENDING','PROCESSING','DONE','FAILED')),
  total_rows        int not null default 0,
  imported_count    int not null default 0,
  failed_count      int not null default 0,
  error_report_url  text,
  created_at        timestamptz not null default now(),
  finished_at       timestamptz
);
create index bulk_import_jobs_store_idx on catalog.bulk_import_jobs (bookstore_user_id, created_at desc);

-- =====================================================================
-- 3. CHAT
-- =====================================================================

create table chat.conversations (
  id               uuid primary key default core.uuid_v7(),
  listing_id       uuid not null references catalog.listings(id),
  buyer_id         uuid not null references auth.users(id),
  seller_id        uuid not null references auth.users(id),
  buyer_unread     int not null default 0,
  seller_unread    int not null default 0,
  last_message_at  timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  constraint conversations_distinct_users check (buyer_id <> seller_id),
  constraint conversations_listing_buyer_uq unique (listing_id, buyer_id)
);
create index conversations_buyer_idx  on chat.conversations (buyer_id, last_message_at desc);
create index conversations_seller_idx on chat.conversations (seller_id, last_message_at desc);

create table chat.messages (
  id                   uuid primary key default core.uuid_v7(),
  conversation_id      uuid not null references chat.conversations(id) on delete cascade,
  sender_id            uuid not null references auth.users(id),
  message_type         text not null default 'TEXT'
                       check (message_type in ('TEXT','EXCHANGE_PROPOSAL_CARD','SYSTEM')),
  body                 text,
  exchange_proposal_id uuid,                   -- FK added below (circular dependency with exchange)
  read_at              timestamptz,
  created_at           timestamptz not null default now(),
  edited_at            timestamptz,
  deleted_at           timestamptz
);
create index messages_conversation_idx on chat.messages (conversation_id, created_at);

-- Lead tracking for bookstores. Only logged-in users can trigger it (viewer_id is required).
create table chat.external_contact_clicks (
  id          uuid primary key default core.uuid_v7(),
  listing_id  uuid not null references catalog.listings(id),
  seller_id   uuid not null references auth.users(id),
  viewer_id   uuid not null references auth.users(id),
  channel     text not null check (channel in ('WHATSAPP','FACEBOOK')),
  created_at  timestamptz not null default now()
);
create index contact_clicks_seller_idx on chat.external_contact_clicks (seller_id, created_at desc);

-- =====================================================================
-- 4. EXCHANGE
-- =====================================================================

create table exchange.proposals (
  id                   uuid primary key default core.uuid_v7(),
  conversation_id      uuid not null references chat.conversations(id),
  parent_proposal_id   uuid references exchange.proposals(id),
  proposer_id          uuid not null references auth.users(id),
  receiver_id          uuid not null references auth.users(id),
  target_listing_id    uuid not null references catalog.listings(id),
  cash_difference_egp  numeric(10,2) not null default 0,           -- + proposer pays, - receiver pays, 0 even swap
  status               text not null default 'PENDING'
                       check (status in ('PENDING','ACCEPTED','DECLINED','COUNTERED','COMPLETED','CANCELLED','EXPIRED')),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  expires_at           timestamptz,
  completed_at         timestamptz,
  constraint proposals_distinct_users check (proposer_id <> receiver_id)
);
create index proposals_conversation_idx on exchange.proposals (conversation_id);
create index proposals_receiver_idx     on exchange.proposals (receiver_id, status, created_at desc);
create index proposals_proposer_idx     on exchange.proposals (proposer_id, created_at desc);
create index proposals_expiry_idx       on exchange.proposals (expires_at) where status = 'PENDING';
-- Double-accept guard (target side): a listing can be the target of only one accepted proposal.
create unique index proposals_one_accepted_target_uq on exchange.proposals (target_listing_id) where status = 'ACCEPTED';

create table exchange.proposal_offered_items (
  proposal_id         uuid not null references exchange.proposals(id) on delete cascade,
  offered_listing_id  uuid not null references catalog.listings(id),
  is_accepted         boolean not null default false,   -- set in the same transaction that accepts the proposal
  primary key (proposal_id, offered_listing_id)
);
create index proposal_items_listing_idx on exchange.proposal_offered_items (offered_listing_id);
-- Double-accept guard (offered side): an offered book can be in only one accepted proposal.
create unique index proposal_items_one_accepted_uq on exchange.proposal_offered_items (offered_listing_id) where is_accepted;

alter table chat.messages
  add constraint messages_exchange_proposal_fk
  foreign key (exchange_proposal_id) references exchange.proposals(id);

-- =====================================================================
-- 5. MODERATION
-- =====================================================================

create table moderation.listing_reports (
  id           uuid primary key default core.uuid_v7(),
  listing_id   uuid not null references catalog.listings(id),
  reporter_id  uuid not null references auth.users(id),
  reason       text not null
               check (reason in ('PIRATED_COPY','FAKE_PRICE','ALREADY_SOLD','SPAM','INAPPROPRIATE')),
  details      text,
  status       text not null default 'OPEN' check (status in ('OPEN','REVIEWED_VALID','DISMISSED')),
  created_at   timestamptz not null default now(),
  constraint listing_reports_one_per_user unique (listing_id, reporter_id)
);
create index listing_reports_open_idx on moderation.listing_reports (created_at) where status = 'OPEN';

create table moderation.actions (
  id              uuid primary key default core.uuid_v7(),
  report_id       uuid references moderation.listing_reports(id),
  listing_id      uuid references catalog.listings(id),
  target_user_id  uuid references auth.users(id),
  admin_id        uuid not null references auth.users(id),
  action_type     text not null
                  check (action_type in ('DISMISS_REPORT','HIDE_LISTING','RESTORE_LISTING','SUSPEND_USER','BAN_USER')),
  reason          text not null,
  created_at      timestamptz not null default now()
);
create index moderation_actions_listing_idx on moderation.actions (listing_id);
create index moderation_actions_user_idx    on moderation.actions (target_user_id);

-- =====================================================================
-- 6. ADS
-- =====================================================================

create table ads.plans (
  id           smallint generated always as identity primary key,
  code         text not null unique,
  name         text not null,
  price_egp    numeric(10,2) not null default 0,
  listing_cap  int,
  features     jsonb not null default '{}',
  is_active    boolean not null default true
);

create table ads.subscriptions (
  id             uuid primary key default core.uuid_v7(),
  store_user_id  uuid not null references auth.users(id),
  plan_id        smallint not null references ads.plans(id),
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  status         text not null default 'ACTIVE' check (status in ('ACTIVE','EXPIRED','CANCELLED'))
);
create index subscriptions_store_idx on ads.subscriptions (store_user_id, ends_at desc);

create table ads.campaigns (
  id                    uuid primary key default core.uuid_v7(),
  bookstore_user_id     uuid not null references auth.users(id),
  ad_type               text not null check (ad_type in ('PROMOTED_LISTING','STORE_BANNER')),
  listing_id            uuid references catalog.listings(id),
  banner_image_url      text,
  target_governorate_id smallint references auth.governorates(id),
  target_district_id    smallint references auth.districts(id),
  target_genre_id       smallint references catalog.genres(id),
  pricing_model         text not null check (pricing_model in ('FLAT_DAILY','CPC','CPM')),
  billing_status        text not null default 'UNPAID' check (billing_status in ('UNPAID','PAID','REFUNDED')),
  budget_egp            numeric(10,2) not null check (budget_egp > 0),
  spent_egp             numeric(10,2) not null default 0,
  starts_at             timestamptz not null,
  ends_at               timestamptz not null,
  status                text not null default 'DRAFT'
                        check (status in ('DRAFT','ACTIVE','PAUSED','ENDED','REJECTED')),
  created_at            timestamptz not null default now(),
  constraint campaigns_promoted_needs_listing check (ad_type <> 'PROMOTED_LISTING' or listing_id is not null),
  constraint campaigns_banner_needs_image     check (ad_type <> 'STORE_BANNER' or banner_image_url is not null),
  constraint campaigns_dates                  check (ends_at > starts_at)
);
create index campaigns_store_idx  on ads.campaigns (bookstore_user_id, created_at desc);
create index campaigns_active_idx on ads.campaigns (target_governorate_id, target_genre_id, ends_at)
  where status = 'ACTIVE' and billing_status = 'PAID';

-- Raw events: append-only, monthly partitions, no FK, BRIN only (high write volume).
-- event_type: 1 = impression, 2 = click
create table ads.ad_events (
  campaign_id  uuid not null,
  event_type   smallint not null check (event_type in (1, 2)),
  created_at   timestamptz not null default now()
) partition by range (created_at);

create index ad_events_created_brin on ads.ad_events using brin (created_at);

create or replace function ads.create_ad_events_partition(p_month date) returns void
language plpgsql set timezone = 'UTC' as $$
declare
  s date := date_trunc('month', p_month)::date;
  e date := (date_trunc('month', p_month) + interval '1 month')::date;
begin
  execute format(
    'create table if not exists ads.ad_events_%s partition of ads.ad_events for values from (%L) to (%L)',
    to_char(s, 'YYYY_MM'), s, e);
end $$;

create table ads.ad_events_default partition of ads.ad_events default;

-- Current month + next two months. The Worker must create next month's partition ahead of time
-- (ads.create_ad_events_partition) and drop raw partitions older than ~90 days.
do $$
declare m date;
begin
  for m in
    select g::date from generate_series(date_trunc('month', now())::date,
                                        (date_trunc('month', now()) + interval '2 months')::date,
                                        interval '1 month') g
  loop
    perform ads.create_ad_events_partition(m);
  end loop;
end $$;

-- Dashboards read this small table, never the raw events (nightly rollup job).
create table ads.campaign_daily_stats (
  campaign_id  uuid not null references ads.campaigns(id) on delete cascade,
  day          date not null,
  impressions  int not null default 0,
  clicks       int not null default 0,
  primary key (campaign_id, day)
);

create table ads.payments (
  id              uuid primary key default core.uuid_v7(),
  store_user_id   uuid not null references auth.users(id),
  campaign_id     uuid references ads.campaigns(id),
  subscription_id uuid references ads.subscriptions(id),
  provider        text not null check (provider in ('PAYMOB','FAWRY','INSTAPAY')),
  provider_ref    text not null,
  amount_egp      numeric(10,2) not null check (amount_egp > 0),
  status          text not null default 'PENDING' check (status in ('PENDING','PAID','FAILED','REFUNDED')),
  created_at      timestamptz not null default now(),
  paid_at         timestamptz,
  unique (provider, provider_ref),
  constraint payments_exactly_one_target check (num_nonnulls(campaign_id, subscription_id) = 1)
);
create index payments_store_idx on ads.payments (store_user_id, created_at desc);

-- =====================================================================
-- 7. NOTIFICATIONS
-- =====================================================================

create table notifications.notifications (
  id            uuid primary key default core.uuid_v7(),
  recipient_id  uuid not null references auth.users(id) on delete cascade,
  type          text not null,
  title_en      text not null,
  title_ar      text not null,
  body_en       text not null,
  body_ar       text not null,
  entity_type   text,
  entity_id     uuid,
  read_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index notifications_recipient_idx on notifications.notifications (recipient_id, created_at desc);
create index notifications_unread_idx    on notifications.notifications (recipient_id) where read_at is null;

create table notifications.push_tokens (
  id              uuid primary key default core.uuid_v7(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  platform        text not null check (platform in ('WEB','ANDROID','IOS')),
  device_token    text not null unique,
  last_active_at  timestamptz not null default now()
);
create index push_tokens_user_idx on notifications.push_tokens (user_id);

create table notifications.preferences (
  user_id                  uuid primary key references auth.users(id) on delete cascade,
  in_app_enabled           boolean not null default true,
  push_enabled             boolean not null default true,
  email_enabled            boolean not null default true,
  whatsapp_alerts_enabled  boolean not null default false
);

-- =====================================================================
-- 8. Housekeeping (called nightly by the Worker; core + auth tables only, to respect module boundaries)
--    Listing/proposal expiry belongs to the Catalog/Exchange modules' own jobs.
-- =====================================================================

create or replace function core.run_housekeeping() returns table(task text, deleted bigint)
language plpgsql as $$
declare n bigint;
begin
  delete from core.outbox_events where processed_at < now() - interval '7 days';
  get diagnostics n = row_count; task := 'outbox_events'; deleted := n; return next;

  delete from auth.otp_codes where created_at < now() - interval '1 day';
  get diagnostics n = row_count; task := 'otp_codes'; deleted := n; return next;

  delete from auth.user_sessions
   where expires_at < now() - interval '7 days' or revoked_at < now() - interval '7 days';
  get diagnostics n = row_count; task := 'user_sessions'; deleted := n; return next;
end $$;

-- =====================================================================
-- 9. updated_at triggers
-- =====================================================================

do $$
declare t text;
begin
  foreach t in array array['auth.users','auth.bookstore_profiles','catalog.listings','exchange.proposals']
  loop
    execute format(
      'create trigger trg_%s_updated before update on %s for each row execute function core.set_updated_at()',
      replace(t, '.', '_'), t);
  end loop;
end $$;

-- =====================================================================
-- 10. Seed data (districts are loaded separately from CSV)
-- =====================================================================

insert into auth.governorates (name_en, name_ar) values
  ('Cairo','القاهرة'), ('Giza','الجيزة'), ('Alexandria','الإسكندرية'), ('Qalyubia','القليوبية'),
  ('Port Said','بورسعيد'), ('Suez','السويس'), ('Dakahlia','الدقهلية'), ('Sharqia','الشرقية'),
  ('Gharbia','الغربية'), ('Monufia','المنوفية'), ('Beheira','البحيرة'), ('Kafr El Sheikh','كفر الشيخ'),
  ('Damietta','دمياط'), ('Ismailia','الإسماعيلية'), ('North Sinai','شمال سيناء'), ('South Sinai','جنوب سيناء'),
  ('Faiyum','الفيوم'), ('Beni Suef','بني سويف'), ('Minya','المنيا'), ('Asyut','أسيوط'),
  ('Sohag','سوهاج'), ('Qena','قنا'), ('Luxor','الأقصر'), ('Aswan','أسوان'),
  ('Red Sea','البحر الأحمر'), ('New Valley','الوادي الجديد'), ('Matrouh','مطروح');

insert into catalog.genres (slug, name_en, name_ar) values
  ('fiction','Fiction','روايات'),
  ('non-fiction','Non-fiction','كتب عامة'),
  ('academic','Academic / University','كتب جامعية'),
  ('school','School textbooks','كتب مدرسية'),
  ('children','Children','أطفال'),
  ('religion','Religion','دين'),
  ('self-development','Self-development','تنمية بشرية'),
  ('history','History','تاريخ'),
  ('science-tech','Science & technology','علوم وتكنولوجيا'),
  ('poetry-literature','Poetry & literature','أدب وشعر'),
  ('comics','Comics & manga','كوميكس ومانجا'),
  ('other','Other','أخرى');

-- =====================================================================
-- 11. Self-check: fail fast if the database locale cannot tokenize Arabic
-- =====================================================================

do $$
begin
  if core.normalize_ar('أَحْمَد') <> 'احمد' then
    raise exception 'core.normalize_ar self-check failed';
  end if;
  if core.to_prefix_tsquery('أحمد') is null then
    raise exception 'Database locale cannot tokenize Arabic. Create the database with a UTF-8 non-C locale (e.g. en_US.UTF-8 or C.UTF-8), not "C".';
  end if;
end $$;

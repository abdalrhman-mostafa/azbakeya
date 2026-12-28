-- 038_profile_platform_links.sql
--
-- Two more places a seller lives online: their own website, and a TikTok account.
--
-- Both are stored canonically, the way the Facebook and Instagram columns already are: the API
-- reduces "azbakeya.com", "https://azbakeya.com/" and "www.azbakeya.com" to one shape before
-- writing, so a page never has to guess what it was given. Nullable and optional - most sellers
-- will fill neither, and nothing about the site requires them.
--
-- The checks below are the columns' own guard, so a value written by hand into the database is the
-- same shape the API writes, and a link to somewhere else can never sit in a column the site
-- renders as the seller's own site.
--
-- Idempotent: every statement is safe to run a second time.

alter table auth.users add column if not exists website_url text;
alter table auth.users add column if not exists tiktok_handle text;

-- A website: https, a host with a dot in it, and no whitespace. The path is left alone beyond that:
-- a shop's site is its own, and refusing an unusual path would be the site deciding what a shop's
-- address may look like.
alter table auth.users drop constraint if exists users_website_url_shape;
alter table auth.users add constraint users_website_url_shape
  check (website_url is null or website_url ~ '^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}([/?#][^[:space:]]*)?$');

-- A TikTok profile: the one canonical shape https://www.tiktok.com/@handle. TikTok's own rule for
-- a username is letters, digits, dots and underscores up to twenty-four.
alter table auth.users drop constraint if exists users_tiktok_handle_shape;
alter table auth.users add constraint users_tiktok_handle_shape
  check (tiktok_handle is null or tiktok_handle ~ '^https://www\.tiktok\.com/@[A-Za-z0-9._]{1,24}$');

comment on column auth.users.website_url is
  'The seller''s own site, canonical https://host/path. Shown on the store page and beside the contact channels.';
comment on column auth.users.tiktok_handle is
  'The seller''s TikTok profile, canonical https://www.tiktok.com/@handle.';

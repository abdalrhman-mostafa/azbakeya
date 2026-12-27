-- 033_page_views.sql
--
-- What the site is being read, live.
--
-- GoatCounter answers "how many people came from Facebook last week", and it answers it from a
-- script in the browser that an ad blocker can delete. This table answers the question he actually
-- asked - who is on the site right now - from the server, so a blocked script changes nothing.
--
-- What is in it: a path, a time, an anonymous session id, the referrer's host, and a device class.
-- What is deliberately not in it: an address, a user id, a cookie that identifies a person, a full
-- referrer URL. The session id is a random uuid the site sets once and never joins to an account,
-- so "how many people" can be counted without knowing who any of them are.
--
-- Ninety days is the whole of it; the worker deletes anything older on its own schedule.

create table if not exists core.page_views (
  id            bigserial primary key,
  path          text        not null,
  viewed_at     timestamptz not null default now(),
  session_id    uuid,
  referrer_host text,
  device        text        not null default 'desktop'
);

create index if not exists page_views_viewed_at_idx on core.page_views (viewed_at desc);
create index if not exists page_views_session_idx on core.page_views (session_id, viewed_at desc);
create index if not exists page_views_path_idx on core.page_views (path, viewed_at desc);

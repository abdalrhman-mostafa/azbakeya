-- 032_content_checks.sql
--
-- What the site draws, checked from outside it.
--
-- On 2026-12-27 the cleanup job deleted photo objects that listing rows still pointed at. The only
-- reason anybody noticed was a seller scrolling his own shelf, and by then fifteen covers were gone
-- and the rest were on a timer. This table is what notices next time: the worker walks every picture
-- a row names, fetches it from the site itself, and leaves one row here. /health/report reads it and
-- the watchdog already reads /health/report, so a picture the site cannot draw turns its own health
-- answer red within a day instead of whenever somebody happens to look.
--
-- One row per check, replaced on every run: this is a status, not a history.

create table if not exists core.content_checks (
  name       text primary key,
  checked_at timestamptz not null,
  checked    integer not null,
  failing    integer not null,
  sample     text
);

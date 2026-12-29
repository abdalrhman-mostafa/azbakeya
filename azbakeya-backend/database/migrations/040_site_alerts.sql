-- 040_site_alerts.sql
--
-- The last verdict of the site probe, so a steady state says nothing at all.
--
-- The probe runs on the worker every ten minutes and asks the site what a visitor's browser asks:
-- the database, the three pages people open first, and /health/report with the key the watchdog
-- reads it with. What it does NOT do is mail every ten minutes. One row per check here holds the
-- last verdict and when we last spoke, so a flip sends one mail, a steady state sends none, and the
-- recovery sends one more. Without this row the only honest behaviour would be a mail per run,
-- which is a mailbox nobody reads by the second hour.
--
-- The verdict itself is written to core.content_checks, where /health/report already reads it.
-- Idempotent.

create table if not exists core.site_alerts (
  name         text primary key,
  state        text not null,
  opened_at    timestamptz,
  last_sent_at timestamptz,
  note         text
);

comment on table core.site_alerts is
  'Last verdict per watched thing, and when we last told somebody. One mail per change of state.';

comment on column core.site_alerts.state is
  'ok or degraded, as the probe found the site on its last run.';

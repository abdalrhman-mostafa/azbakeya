-- 017_email_notices.sql
--
-- One row per notice that has been emailed, keyed by the thing that happened rather than by the
-- request that caused it. A retried job, a double click or a page reload inserts nothing the second
-- time, so nobody receives the same notice twice.
--
-- The claim is the insert itself: whoever gets a row back owns the send, and a send that fails
-- leaves the row behind rather than trying again in a loop. A notice is a courtesy; the action that
-- caused it has already happened and must never depend on the mail.
--
-- Idempotent.

create schema if not exists notify;

create table if not exists notify.email_notices (
    kind       text        not null,
    subject_id uuid        not null,
    sent_at    timestamptz not null default now(),
    primary key (kind, subject_id)
);

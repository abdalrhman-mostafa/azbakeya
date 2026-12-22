-- 016_user_language.sql
--
-- The language an account reads in.
--
-- Email has to pick one language, and picking it from the page a person happened to be on when
-- the message was triggered would flip a seller's mail without them asking. So the account
-- carries the answer: it starts as the language of the page they signed up on, it changes when
-- they use the other one while signed in, and every message reads it.
--
-- 'en' is the default because it is what the site was before Arabic existed, and an account
-- created before this column means exactly that.
--
-- Idempotent.

alter table auth.users add column if not exists preferred_language text not null default 'en';

alter table auth.users drop constraint if exists users_preferred_language_check;
alter table auth.users add constraint users_preferred_language_check
    check (preferred_language in ('en', 'ar'));

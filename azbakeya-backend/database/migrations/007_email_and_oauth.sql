-- 007_email_and_oauth.sql
-- Two small tables the sign-in flows need, and one housekeeping row so neither grows forever.
--
-- auth.email_tokens    the single-use links behind "verify your email" and "reset your password".
--                      Only the SHA-256 of the token is stored, exactly like a session: a copy of
--                      this table cannot be replayed as a working link.
-- auth.oauth_states    the `state` and PKCE `code_verifier` of a Google sign-in that is in flight,
--                      so the callback can prove the round trip started on this server. Single use
--                      and short-lived.
--
-- Idempotent: every statement is safe to run a second time.

create table if not exists auth.email_tokens (
  id            uuid primary key default core.uuid_v7(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  purpose       text not null check (purpose in ('VERIFY_EMAIL','RESET_PASSWORD')),
  token_hash    text not null unique,
  expires_at    timestamptz not null,
  consumed_at   timestamptz,
  requested_ip  inet,
  created_at    timestamptz not null default now()
);

create index if not exists email_tokens_user_idx
  on auth.email_tokens (user_id, purpose, created_at desc);

-- The lookup a link click performs: one live token per hash.
create index if not exists email_tokens_live_idx
  on auth.email_tokens (token_hash) where consumed_at is null;

comment on table auth.email_tokens is
  'Single-use, expiring links for email verification and password reset. token_hash is SHA-256 of the token.';

create table if not exists auth.oauth_states (
  state          text primary key,
  code_verifier  text not null,
  return_to      text,
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null,
  consumed_at    timestamptz
);

create index if not exists oauth_states_expiry_idx on auth.oauth_states (expires_at);

comment on table auth.oauth_states is
  'In-flight OAuth round trips: the state parameter and the PKCE verifier. Consumed once, then dead.';

-- ---------------------------------------------------------------------------
-- Housekeeping now also clears spent and expired sign-in links. The function is
-- re-created in full so it stays the single definition; the shape is unchanged.
-- ---------------------------------------------------------------------------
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

  delete from auth.email_tokens
   where expires_at < now() - interval '1 day' or consumed_at < now() - interval '1 day';
  get diagnostics n = row_count; task := 'email_tokens'; deleted := n; return next;

  delete from auth.oauth_states
   where expires_at < now() - interval '1 day' or consumed_at < now() - interval '1 day';
  get diagnostics n = row_count; task := 'oauth_states'; deleted := n; return next;
end $$;

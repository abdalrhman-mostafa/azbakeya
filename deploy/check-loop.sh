#!/usr/bin/env bash
#
# Is anybody using the loop, and did the site tell him?
#
# "I get nothing when someone reserves my book" can mean three different things: nobody reserved
# anything, the row was written and the seller never looked, or the notice was written and the mail
# never went. Reading the code cannot tell those apart; the database can. This script only reads:
# every statement below is a SELECT, and nothing personal is printed - counts, ids shortened to eight
# characters, kinds and times.
#
# Run by .github/workflows/email-check.yml over SSM, after deploy/check-email.sh.

set -euo pipefail

: "${DEPLOY_PATH:?DEPLOY_PATH must be set}"
cd "$DEPLOY_PATH"

log() { printf '%s  %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }

PG_ID="$(docker compose -f compose.prod.yml ps -q postgres 2>/dev/null | head -n1 || true)"
[ -n "$PG_ID" ] || PG_ID="$(docker ps --format '{{.ID}} {{.Image}}' | awk 'tolower($2) ~ /postgres/ {print $1; exit}')"
[ -n "$PG_ID" ] || { echo "no postgres container is running" >&2; exit 1; }

PG_USER="$(docker exec "$PG_ID" printenv POSTGRES_USER 2>/dev/null || echo postgres)"
PG_DB="$(docker exec "$PG_ID" printenv POSTGRES_DB 2>/dev/null || true)"
[ -n "$PG_DB" ] || { echo "the postgres container has no POSTGRES_DB" >&2; exit 1; }

q() { docker exec -i "$PG_ID" psql -U "$PG_USER" -d "$PG_DB" -tA -F'|' -v ON_ERROR_STOP=1 -c "$1"; }

log "accounts"
q "select 'users', count(*)::text from auth.users
   union all select 'verified', count(*)::text from auth.users where email_verified_at is not null
   union all select 'unverified', count(*)::text from auth.users where email_verified_at is null" | sed 's/^/  /'

log "conversations and messages"
q "select 'conversations', count(*)::text from chat.conversations
   union all select 'direct (no listing)', count(*)::text from chat.conversations where listing_id is null
   union all select 'messages', count(*)::text from chat.messages
   union all select 'messages 7d', count(*)::text from chat.messages where created_at > now() - interval '7 days'
   union all select 'last message', coalesce(max(created_at)::text, 'never') from chat.messages" | sed 's/^/  /'

log "reservations"
q "select 'total', count(*)::text from catalog.reservations
   union all select 'last', coalesce(max(created_at)::text, 'never') from catalog.reservations" | sed 's/^/  /' \
  || log "  (catalog.reservations not readable: $(q "select 'n/a'" 2>&1 | head -1))"

log "notifications written"
q "select type, count(*)::text, max(created_at)::text from notifications.notifications group by type order by 2 desc" | sed 's/^/  /' || log "  (could not read notifications)"

log "the last five notifications, for whoever received them"
q "select left(recipient_id::text, 8), type, entity_type, created_at, coalesce(read_at::text, 'unread') from notifications.notifications order by created_at desc limit 5" | sed 's/^/  /'

log "mail notices claimed (one row per notice the app tried to send)"
q "select kind, count(*), max(created_at)::text from notify.email_notices group by kind order by 2 desc" | sed 's/^/  /'

log "email switch per account (default is on when there is no row)"
q "select left(u.id::text, 8), coalesce(p.email_enabled::text, 'no row (on)')
     from auth.users u left join notifications.preferences p on p.user_id = u.id
    order by u.created_at desc limit 10" | sed 's/^/  /'

log "done"

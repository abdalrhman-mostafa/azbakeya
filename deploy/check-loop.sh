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

set -uo pipefail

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
q "select kind, count(*)::text, max(sent_at)::text from notify.email_notices group by kind order by 2 desc" | sed 's/^/  /' || log "  (could not read notify.email_notices)"

log "email switch per account (default is on when there is no row)"
q "select left(u.id::text, 8), coalesce(p.email_enabled::text, 'no row (on)')
     from auth.users u left join notifications.preferences p on p.user_id = u.id
    order by u.created_at desc limit 10" | sed 's/^/  /'

# The two accounts that are his own, by the ids the site gave them: what each one has actually been
# told, and when. A thread where he is the seller is the thing the complaint is about.
log "the owner's accounts"
for id in 01a2956e-7111-73a5-810f-8ddc82aa628d 01a29584-94de-7268-bcd5-22e0b691f1c4; do
  q "select '${id:0:8}', 'seller threads', count(*)::text from chat.conversations where seller_id = '$id'
     union all select '${id:0:8}', 'buyer threads', count(*)::text from chat.conversations where buyer_id = '$id'
     union all select '${id:0:8}', 'messages received', count(*)::text from chat.messages m
        join chat.conversations c on c.id = m.conversation_id
       where m.sender_id <> '$id' and (c.seller_id = '$id' or c.buyer_id = '$id')
     union all select '${id:0:8}', 'notifications', count(*)::text from notifications.notifications where recipient_id = '$id'
     union all select '${id:0:8}', 'last notification', coalesce(max(created_at)::text, 'never')
        from notifications.notifications where recipient_id = '$id'
     union all select '${id:0:8}', 'reservations on their listings', count(*)::text
        from catalog.reservations r join catalog.listings l on l.id = r.listing_id where l.seller_id = '$id'" | sed 's/^/  /' \
    || log "  (could not read ${id:0:8})"
done

# Who was actually told in the last week, by the name the site shows for them: the store name when
# the account has one, the display name otherwise. Public names only, never an email.
log "told in the last 7 days"
q "select coalesce(b.store_name, u.full_name), n.type, count(*)::text, max(n.created_at)::text
     from notifications.notifications n
     join auth.users u on u.id = n.recipient_id
     left join auth.bookstore_profiles b on b.user_id = u.id
    where n.created_at > now() - interval '7 days'
    group by 1, 2 order by 4 desc limit 12" | sed 's/^/  /' || log "  (could not read the join)"

log "the reservations, with the seller each one told"
q "select left(r.listing_id::text, 8), coalesce(b.store_name, u.full_name), r.created_at::text
     from catalog.reservations r
     join catalog.listings l on l.id = r.listing_id
     join auth.users u on u.id = l.seller_id
     left join auth.bookstore_profiles b on b.user_id = u.id
    order by r.created_at desc limit 6" | sed 's/^/  /' || log "  (could not read reservations)"

log "done"

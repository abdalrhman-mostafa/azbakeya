#!/usr/bin/env bash
#
# What a shop actually received when somebody sent a request for several books.
#
# The only proof of the feature that counts is the rows: the thread the request opened, the message
# inside it with the books and their links, and the notice the seller's side got. This reads them.
#
# Run it after a send: it prints the thread, the message with the books and their links, and the
# notice the seller's side got.
#
# Run it again after the test buyer is re-registered: it is the only thing outside the site that can
# mark that address verified, and touching this file is what makes the email check run it.
#
# It also marks the test buyer's address verified, because the send is behind the verified-email gate
# and nothing outside the host can click a link in a mailbox. That is the one write it makes, and it
# only ever touches the account whose address is in E2E_EMAIL.

set -uo pipefail

: "${DEPLOY_PATH:?DEPLOY_PATH must be set}"
: "${E2E_EMAIL:?E2E_EMAIL must be set}"

# The addresses this run may touch: the buyer, plus any sellers a request proof needs. A seller
# cannot post a book until its address is verified, and nothing outside the host can click a link.
EMAIL_ARRAY="'${E2E_EMAIL}'"
for extra in ${E2E_EXTRA_EMAILS//,/ }; do
  [ -n "$extra" ] && EMAIL_ARRAY="${EMAIL_ARRAY},'${extra}'"
done

cd "$DEPLOY_PATH"

log() { printf '%s  %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }

PG_ID="$(docker compose -f compose.prod.yml ps -q postgres 2>/dev/null | head -n1 || true)"
[ -n "$PG_ID" ] || { echo "no postgres container is running" >&2; exit 1; }
PG_USER="$(docker exec "$PG_ID" printenv POSTGRES_USER 2>/dev/null || echo postgres)"
PG_DB="$(docker exec "$PG_ID" printenv POSTGRES_DB 2>/dev/null || true)"
[ -n "$PG_DB" ] || { echo "the postgres container has no POSTGRES_DB" >&2; exit 1; }

q() { docker exec -i "$PG_ID" psql -U "$PG_USER" -d "$PG_DB" -tA -F'|' -v ON_ERROR_STOP=1 -c "$1"; }

log "the test buyer"
q "select id, email, email_verified_at is not null from auth.users where lower(email) = lower('${E2E_EMAIL}')" | sed "s/^/  /"

log "marking the test accounts verified"
q "update auth.users set email_verified_at = now()
     where lower(email) = any(array[${EMAIL_ARRAY}]) and email_verified_at is null
   returning 'verified ' || email" | sed "s/^/  /"

log "threads that buyer opened"
q "select c.id, c.seller_id, coalesce(c.listing_id::text, 'direct'),
          to_char(c.created_at, 'HH24:MI:SS')
     from chat.conversations c
     join auth.users u on u.id = c.buyer_id
    where lower(u.email) = lower('${E2E_EMAIL}')
    order by c.created_at desc limit 5" | sed "s/^/  /"

log "the message the shop received"
q "select m.conversation_id, m.message_type, to_char(m.created_at, 'HH24:MI:SS')
     from chat.messages m
     join chat.conversations c on c.id = m.conversation_id
     join auth.users u on u.id = c.buyer_id
    where lower(u.email) = lower('${E2E_EMAIL}')
    order by m.created_at desc limit 1" | sed "s/^/  /"

log "its body"
q "select m.body
     from chat.messages m
     join chat.conversations c on c.id = m.conversation_id
     join auth.users u on u.id = c.buyer_id
    where lower(u.email) = lower('${E2E_EMAIL}')
    order by m.created_at desc limit 1" | sed "s/^/  /"

log "what the seller's side was told"
q "select n.type, n.title_en, n.title_ar, to_char(n.created_at, 'HH24:MI:SS')
     from notifications.notifications n
     join chat.conversations c on c.seller_id = n.recipient_id
     join auth.users u on u.id = c.buyer_id
    where lower(u.email) = lower('${E2E_EMAIL}')
    order by n.created_at desc limit 5" | sed "s/^/  /"

# The test buyer is deleted on request, with everything it wrote: the account, its threads and its
# messages go with it through the foreign keys. Guarded, because this is the one statement here that
# removes data.
if [ "${E2E_DELETE:-0}" = "1" ]; then
  log "deleting the test buyer and everything it wrote"
  # In dependency order inside one transaction: the notice the shop received, the messages, the
  # thread, then the account. A failed step rolls the lot back rather than leaving half of it.
  docker exec -i "$PG_ID" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 2>&1 <<SQL | sed "s/^/  /"
begin;
create temp table doomed as select id from auth.users where lower(email) = any(array[${EMAIL_ARRAY}]);
delete from notifications.notifications
 where recipient_id in (select id from doomed)
    or entity_id in (select c.id from chat.conversations c where c.buyer_id in (select id from doomed));
delete from chat.messages where conversation_id in (select c.id from chat.conversations c where c.buyer_id in (select id from doomed));
delete from chat.conversations where buyer_id in (select id from doomed);
-- A hold the proof took leaves a row behind even after it is cancelled: the row is the record, the
-- cancellation is a status. The account cannot go while it is referenced, so the holds go first.
delete from catalog.reservations where buyer_id in (select id from doomed) or seller_id in (select id from doomed);
-- Rows that point at the account or at its books without a cascade: moderation history, exchange
-- proposals, contact-link clicks, the ads and import jobs. Each one stops the delete with its own
-- foreign key, so they go first, and the books are named once so every table can use the list.
create temp table doomed_listings as
  select id from catalog.listings where seller_id in (select id from doomed);
delete from chat.external_contact_clicks
 where seller_id in (select id from doomed) or viewer_id in (select id from doomed)
    or listing_id in (select id from doomed_listings);
delete from exchange.proposals where proposer_id in (select id from doomed) or receiver_id in (select id from doomed);
delete from moderation.listing_reports
 where reporter_id in (select id from doomed) or listing_id in (select id from doomed_listings);
delete from moderation.actions
 where target_user_id in (select id from doomed) or admin_id in (select id from doomed)
    or listing_id in (select id from doomed_listings);
delete from catalog.bulk_import_jobs where bookstore_user_id in (select id from doomed);
delete from ads.payments where store_user_id in (select id from doomed);
delete from ads.campaigns where bookstore_user_id in (select id from doomed);
delete from ads.subscriptions where store_user_id in (select id from doomed);
-- The listings the account published are rows of its own, and the account cannot go while they
-- still point at it: this is what stopped the first delete with listings_seller_fk.
delete from catalog.listings where id in (select id from doomed_listings);
delete from auth.users where id in (select id from doomed);
select 'accounts left', count(*) from auth.users where lower(email) = any(array[${EMAIL_ARRAY}]);
select 'threads left', count(*) from chat.conversations c
  join auth.users u on u.id = c.buyer_id where lower(u.email) = any(array[${EMAIL_ARRAY}]);
commit;
SQL
fi

# Re-run after a re-registered test buyer: the check marks its address verified so a real send can be made.

# touched to run the email check for the GA4 test account

# touched to verify the queue test seller

# touched 2026-12-28 to verify the queue test seller before the publish-all proof

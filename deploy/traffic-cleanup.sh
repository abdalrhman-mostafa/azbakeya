#!/usr/bin/env bash
#
# Remove the rows that are not readers.
#
# Two kinds exist and neither can be a visit: a path of /probe, which was a reachability probe run
# from inside the frontend container, and a row with no session id, which no browser ever produces -
# the middleware always sets one before it posts. The hand-sent /browse row from the first evening
# is one of those.
#
# Idempotent and narrow on purpose: it deletes those two signatures and nothing else, and prints how
# many rows it removed. Run by .github/workflows/email-check.yml over SSM, after the traffic report.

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

log "removing probe rows and rows with no session"
q "with removed as (
     delete from core.page_views
      where path = '/probe' or session_id is null
     returning 1
   )
   select 'removed', count(*)::text from removed" | sed 's/^/  /'

log "what is left"
q "select 'page views', count(*)::text from core.page_views
   union all select 'visitors', count(distinct session_id)::text from core.page_views" | sed 's/^/  /'

#!/usr/bin/env bash
#
# Delete the page views written before the counter was fixed.
#
# The first version counted every request the router made - a prefetch for each link on a page, and
# a stylesheet - so the evening of 27 December holds about seven hundred rows that are not page
# views. v0.1.10 (be440c8) is the release that made one page load one row, and the moment it went
# live is the moment the frontend container was created. That timestamp is the cutoff, taken from
# the host rather than from a guess, and the script refuses to delete anything unless the running
# frontend image really is that release. It is meant to run once: the cutoff is that container's
# creation time, so on any later deploy the guard stops it rather than eating the rows after it.
#
# Anything at or after the cutoff is left alone. A session after the cutoff with an implausible
# number of views is printed and not touched.

set -uo pipefail

: "${DEPLOY_PATH:?DEPLOY_PATH must be set}"
cd "$DEPLOY_PATH"

log() { printf '%s  %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }

PG_ID="$(docker compose -f compose.prod.yml ps -q postgres 2>/dev/null | head -n1 || true)"
[ -n "$PG_ID" ] || { echo "no postgres container is running" >&2; exit 1; }
FE_ID="$(docker compose -f compose.prod.yml ps -q frontend 2>/dev/null | head -n1 || true)"
[ -n "$FE_ID" ] || { echo "no frontend container is running" >&2; exit 1; }

PG_USER="$(docker exec "$PG_ID" printenv POSTGRES_USER 2>/dev/null || echo postgres)"
PG_DB="$(docker exec "$PG_ID" printenv POSTGRES_DB 2>/dev/null || true)"
[ -n "$PG_DB" ] || { echo "the postgres container has no POSTGRES_DB" >&2; exit 1; }

q() { docker exec -i "$PG_ID" psql -U "$PG_USER" -d "$PG_DB" -tA -F'|' -v ON_ERROR_STOP=1 -c "$1"; }

IMAGE="$(docker inspect -f '{{.Config.Image}}' "$FE_ID")"
CREATED="$(docker inspect -f '{{.Created}}' "$FE_ID" | sed 's/\.[0-9]*Z$/Z/')"

log "the running frontend"
printf '  image   %s\n  created %s\n' "$IMAGE" "$CREATED"

case "$IMAGE" in
  *be440c84b49b1b62ee603b44c8e0d01760c6d6b3*) ;;
  *) echo "the running frontend is not a release this cutoff was checked against; nothing deleted" >&2; exit 1 ;;
esac

log "rows written before the fix went live"
q "select count(*)::text from core.page_views where viewed_at < '${CREATED}'::timestamptz" | sed 's/^/  /'

log "deleting them"
q "with removed as (
     delete from core.page_views where viewed_at < '${CREATED}'::timestamptz
     returning 1
   )
   select 'removed', count(*)::text from removed" | sed 's/^/  /'

log "what is left"
q "select 'page views', count(*)::text from core.page_views
   union all select 'visitors', count(distinct session_id)::text from core.page_views
   union all select 'on the site now', count(distinct session_id)::text from core.page_views
     where viewed_at > now() - interval '5 minutes'
   union all select 'first row', coalesce(min(viewed_at)::text, 'never') from core.page_views" | sed 's/^/  /'

log "what the page lists"
q "select path, count(*)::text from core.page_views
     group by path order by count(*) desc limit 8" | sed 's/^/  /'

log "sessions after the cutoff with more than twenty views (not deleted)"
q "select substr(session_id::text, 1, 8), count(*)::text
     from core.page_views
     where viewed_at >= '${CREATED}'::timestamptz
     group by 1 having count(*) > 20 order by count(*) desc limit 5" | sed 's/^/  /'

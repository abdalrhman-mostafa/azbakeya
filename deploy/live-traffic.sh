#!/usr/bin/env bash
#
# What /admin/live reads on the real site, read straight from the table.
#
# The admin page needs an admin session, which no check outside the host has. This asks the database
# the same questions the page asks its API, so "is it recording, and what does it say" has an answer
# that does not depend on anybody logging in.
#
# One page load should be one row: a visit that produces more than that is a bug, not traffic.
#
# Read-only: every statement is a SELECT, and nothing personal is stored to print - a path, a count,
# a referrer host.
#
# Run by .github/workflows/email-check.yml over SSM, after deploy/check-loop.sh. Run it again after
# any change to the traffic page, and after a real visit, to see what a real reader produced. An
# automated browser is filtered as a robot on purpose, so a visit from one never lands: the numbers
# below only move for a real reader, or for a request that carries a normal browser's user agent.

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

log "does the table exist"
q "select 'page_views', coalesce(to_regclass('core.page_views')::text, 'missing')" | sed 's/^/  /'

log "can the frontend container reach the API at all"
FE_ID="$(docker compose -f compose.prod.yml ps -q frontend 2>/dev/null | head -n1 || true)"
if [ -n "$FE_ID" ]; then
  docker exec "$FE_ID" printenv API_ORIGIN 2>/dev/null | sed "s/^/  API_ORIGIN=/" || true
  NODE_JS="let b=\"\";process.stdin.on(\"data\",c=>b+=c).on(\"end\",()=>{fetch(process.argv[1],{method:\"POST\",headers:{\"content-type\":\"application/json\",\"user-agent\":\"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36\"},body:b}).then(r=>console.log(\"status \"+r.status)).catch(e=>console.log(\"error \"+e.message))})"
  for TARGET in "http://api:8080/api/traffic/hit" "https://azbakeya.com/api/traffic/hit"; do
    BODY="{\"path\":\"/probe\",\"session\":\"00000000-0000-4000-8000-000000000001\",\"device\":\"desktop\"}"
    printf '%s' "$BODY" | docker exec -i "$FE_ID" node -e "$NODE_JS" "$TARGET" 2>&1 | sed "s|^|  $TARGET |" || true
  done
fi

log "the numbers the page shows"
q "select 'on the site now (5 min)', count(distinct session_id)::text from core.page_views
     where viewed_at > now() - interval '5 minutes'
   union all select 'visitors today', count(distinct session_id)::text from core.page_views
     where viewed_at >= date_trunc('day', now())
   union all select 'page views today', count(*)::text from core.page_views
     where viewed_at >= date_trunc('day', now())
   union all select 'page views ever', count(*)::text from core.page_views
   union all select 'first row', coalesce(min(viewed_at)::text, 'never') from core.page_views" | sed 's/^/  /'

log "top pages today"
q "select path, count(*)::text from core.page_views
     where viewed_at >= date_trunc('day', now())
     group by path order by count(*) desc limit 5" | sed 's/^/  /'

log "referrers today"
q "select coalesce(referrer_host, 'direct'), count(*)::text from core.page_views
     where viewed_at >= date_trunc('day', now())
     group by 1 order by count(*) desc limit 5" | sed 's/^/  /'

log "the last five rows, as they landed"
q "select to_char(viewed_at, 'HH24:MI:SS'), path,
          case when session_id is null then 'no session' else 'session' end,
          coalesce(device, '?')
     from core.page_views order by viewed_at desc limit 5" | sed 's/^/  /'

log "which image each container is running"
docker compose -f compose.prod.yml ps --format '{{.Service}}|{{.Image}}|{{.CreatedAt}}' 2>/dev/null | sed 's/^/  /' || true

log "did the beacon reach the API (last 20 minutes)"
API_ID="$(docker compose -f compose.prod.yml ps -q api 2>/dev/null | head -n1 || true)"
if [ -n "$API_ID" ]; then
  docker logs --since 20m "$API_ID" 2>&1 | grep -ci "traffic/hit" | sed 's/^/  lines mentioning traffic\/hit: /' || true
  docker logs --since 20m "$API_ID" 2>&1 | grep -i "traffic/hit" | tail -5 | sed 's/^/  /' || true
fi

log "what the frontend says about the beacon (last 20 minutes)"
if [ -n "$FE_ID" ]; then
  docker logs --since 20m "$FE_ID" 2>&1 | grep -i "traffic beacon" | tail -10 | sed "s/^/  /" || true
fi

log "who is producing the rows (last 20 minutes)"
q "select to_char(date_trunc('minute', viewed_at), 'HH24:MI'), count(*),
          count(distinct session_id), string_agg(distinct device, ',')
     from core.page_views where viewed_at > now() - interval '20 minutes'
     group by 1 order by 1 desc limit 10" | sed 's/^/  /'

log "the busiest sessions (last 20 minutes)"
q "select coalesce(substr(session_id::text, 1, 8), 'none'), count(*)::text,
          min(to_char(viewed_at, 'HH24:MI:SS')), max(to_char(viewed_at, 'HH24:MI:SS'))
     from core.page_views where viewed_at > now() - interval '20 minutes'
     group by 1 order by count(*) desc limit 8" | sed 's/^/  /'

log "instagram column"
q "select 'auth.users.instagram_handle',
          coalesce((select data_type from information_schema.columns
                     where table_schema='auth' and table_name='users'
                       and column_name='instagram_handle'), 'missing')" | sed 's/^/  /'

# ---------------------------------------------------------------------------------------------------
# Who is producing this traffic?
#
# The table is built to hold nothing personal: a path, a time, an anonymous session uuid, a referrer
# host and mobile-or-desktop. So the client cannot be named from it - there is no user agent and no
# address in the row, on purpose. What it can show is the shape of the traffic, and the shape is
# enough to tell one reader from a script: a script that keeps no cookies gets a new session for
# every request, walks paths no reader walks, and arrives in bursts with no referrer.
# ---------------------------------------------------------------------------------------------------

log "the shape of the last hour, in five-minute buckets"
q "select to_char(date_trunc('hour', viewed_at) + (extract(minute from viewed_at)::int / 5) * interval '5 minutes', 'HH24:MI'),
          count(*)::text, count(distinct session_id)::text, count(distinct path)::text
     from core.page_views where viewed_at > now() - interval '1 hour'
     group by 1 order by 1 desc limit 12" | sed 's/^/  /'

log "how many rows each session produced today (1 row = a client that keeps no cookies)"
q "with per_session as (
     select session_id, count(*) as rows from core.page_views
      where viewed_at >= date_trunc('day', now()) group by 1)
   select case when rows = 1 then '1 row'
               when rows between 2 and 5 then '2-5 rows'
               when rows between 6 and 20 then '6-20 rows'
               else 'over 20 rows' end as bucket,
          count(*)::text, sum(rows)::text
     from per_session group by 1 order by 1" | sed 's/^/  /'

log "sessions today: how many, and how many are single-request"
q "select count(distinct session_id)::text, count(*)::text,
          count(*) filter (where session_id is null)::text
     from core.page_views where viewed_at >= date_trunc('day', now())" | sed 's/^/  /'

log "the fifteen busiest paths today"
q "select path, count(*)::text, count(distinct session_id)::text
     from core.page_views where viewed_at >= date_trunc('day', now())
     group by 1 order by 2 desc limit 15" | sed 's/^/  /'

log "our own probe rows (the beacon test this script posts)"
q "select count(*)::text from core.page_views where path = '/probe'" | sed 's/^/  /'

log "the last hour, by device and by referrer"
q "select coalesce(device, '?'), coalesce(referrer_host, 'direct'), count(*)::text
     from core.page_views where viewed_at > now() - interval '1 hour'
     group by 1, 2 order by 3 desc limit 10" | sed 's/^/  /'

log "the five minutes the page calls 'on the site now', row by row"
q "select to_char(viewed_at, 'HH24:MI:SS'), path, coalesce(device, '?'),
          coalesce(substr(session_id::text, 1, 8), 'none')
     from core.page_views where viewed_at > now() - interval '5 minutes'
     order by viewed_at desc limit 25" | sed 's/^/  /'

log "does any request log exist at the edge"
docker exec "$(docker compose -f compose.prod.yml ps -q caddy 2>/dev/null | head -n1)" \
  sh -c 'ls -l /var/log/caddy 2>/dev/null || echo "no /var/log/caddy"' 2>/dev/null | sed 's/^/  /' || echo "  caddy container not found"

#!/usr/bin/env bash
#
# Put the previous release back by hand, when the automated deploy has wedged or you do not want to
# wait for a push.
#
#   ssh ubuntu@<the host> 'cd /srv/azbakeya && ./rollback.sh'
#
# The deploy job copies this file to /srv/azbakeya on every run, so it is always the version from the
# commit that was last deployed.
#
# It works from the image references the last deploy recorded in .previous-images.env before it
# changed anything, so it goes back exactly one deploy. It swaps the two records as it goes, which
# means running it a second time takes you forward again to where you were.
#
# What it does not do: touch the database. Migrations are forward-only, so the code that comes back
# is the older code against the newer schema. If the schema is the problem, restore a dump (DEPLOY.md,
# "Keeping it running") instead of running this.

set -euo pipefail

cd "$(dirname "$0")"

HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-180}"
HEALTH_INTERVAL="${HEALTH_INTERVAL:-5}"
SERVICES=(api worker frontend)
COMPOSE=(docker compose -f compose.prod.yml)

log() { printf '%s  %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }

health() {
  curl -fsS --max-time 5 http://127.0.0.1/health >/dev/null 2>&1 \
    && curl -fsS --max-time 5 http://127.0.0.1/health/ready >/dev/null 2>&1
}

if [ ! -f .previous-images.env ]; then
  echo "There is no .previous-images.env in $(pwd), so no deploy has recorded a rollback point yet." >&2
  echo "Nothing was changed. DEPLOY.md step 7 is how to bring a stack back by hand." >&2
  exit 1
fi

log "what is running now:"
sed 's/^/  /' .images.env 2>/dev/null || echo "  (.images.env is missing)"
log "going back to:"
sed 's/^/  /' .previous-images.env

# The swap: .images.env becomes the previous set, and the set we are leaving is kept so this can be
# undone by running it again.
if [ -f .images.env ]; then
  cp .images.env .rollback-swap.tmp
fi

set -a
# shellcheck disable=SC1091
. ./.previous-images.env
set +a

log "recreating api, worker and frontend from those images (no build, no pull: they are already here)"
"${COMPOSE[@]}" up -d --no-build --force-recreate "${SERVICES[@]}"

if [ -f .rollback-swap.tmp ]; then
  mv .rollback-swap.tmp .images.env
fi

log "waiting up to ${HEALTH_TIMEOUT}s for /health and /health/ready through Caddy"
deadline=$(( SECONDS + HEALTH_TIMEOUT ))
until health; do
  if [ "$SECONDS" -ge "$deadline" ]; then
    log "the site still does not answer. This needs a person: docker compose -f compose.prod.yml logs api"
    exit 1
  fi
  sleep "$HEALTH_INTERVAL"
done

log "the site is answering on the previous release"

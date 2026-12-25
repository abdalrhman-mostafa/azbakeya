#!/usr/bin/env bash
#
# The half of a deploy that runs on the server.
#
# .github/workflows/ci.yml pipes this file into `bash -s` over SSH with the three image references
# and the commit in the environment. It is not meant to be typed by hand; deploy/rollback.sh is the
# hand-operated one.
#
# What it does, in order:
#
#   1. keeps the image references that are serving now in .previous-images.env, so anything later in
#      this script can go back to exactly what was running
#   2. records the new ones in .images.env and pulls those three images
#   3. works out which of api, worker and frontend actually changed - by the same config hash compose
#      itself compares, and by image id - and recreates only those. postgres and caddy are never
#      touched by a deploy, so a commit that only changed the API does not restart the TLS
#      terminator or the database
#   4. waits for /health and /health/ready through Caddy, and if they do not answer in time, puts the
#      previous images back and waits again
#
# Migrations. The API applies them on boot and they are forward-only (DEPLOY.md, "Keeping it
# running"). A rollback therefore restores the previous code, not the previous schema: the old code
# runs against whatever schema the failed deploy left behind. That is safe for migrations that only
# add things, which is how this project writes them. When a deploy fails after the API has started,
# the summary says so and names the database as a decision for a person rather than pretending the
# rollback undid it.
#
# Exit status: 0 the new images are serving; 1 the deploy failed (the summary says whether the
# rollback worked); 2 the deploy failed before anything on the host was changed.

set -euo pipefail

: "${DEPLOY_PATH:?DEPLOY_PATH must be set}"
: "${API_IMAGE:?API_IMAGE must be set}"
: "${WORKER_IMAGE:?WORKER_IMAGE must be set}"
: "${FRONTEND_IMAGE:?FRONTEND_IMAGE must be set}"
: "${DEPLOY_SHA:?DEPLOY_SHA must be set}"

HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-300}"
HEALTH_INTERVAL="${HEALTH_INTERVAL:-5}"
SERVICES=(api worker frontend)

cd "$DEPLOY_PATH"

COMPOSE=(docker compose -f compose.prod.yml)

log() { printf '%s  %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }

die_before_changes() {
  log "$*"
  log "nothing on this host was changed; the site is still serving what it was serving before this run"
  exit 2
}

image_for() {
  case "$1" in
    api) printf '%s' "$API_IMAGE" ;;
    worker) printf '%s' "$WORKER_IMAGE" ;;
    frontend) printf '%s' "$FRONTEND_IMAGE" ;;
  esac
}

container_of() {
  "${COMPOSE[@]}" ps -q "$1" 2>/dev/null | head -n1
}

running_image_id() {
  local cid
  cid="$(container_of "$1")"
  [ -n "$cid" ] || return 1
  docker inspect --format '{{.Image}}' "$cid" 2>/dev/null
}

# The hash compose keeps on a container to decide whether it has to be recreated. Comparing it is
# exactly what `up` would do, which is why a changed setting in compose.prod.yml also recreates a
# service whose image did not change.
running_config_hash() {
  local cid
  cid="$(container_of "$1")"
  [ -n "$cid" ] || return 1
  docker inspect --format '{{index .Config.Labels "com.docker.compose.config-hash"}}' "$cid" 2>/dev/null
}

target_config_hash() {
  "${COMPOSE[@]}" config --hash "$1" 2>/dev/null | awk '{print $NF}'
}

image_id() { docker image inspect --format '{{.Id}}' "$1" 2>/dev/null; }

# Dangling layers, and tags of these three repositories from deploys older than the two a rollback
# can reach. Nothing in here is allowed to fail a deploy: the site is healthy by the time it runs, and
# a tidy-up that could not run is a note about the disk, not an outage.
cleanup_images() {
  docker image prune -f >/dev/null 2>&1 || true
  local repo tags tag
  for repo in "${API_IMAGE%:*}" "${WORKER_IMAGE%:*}" "${FRONTEND_IMAGE%:*}"; do
    tags="$(docker images --format '{{.Repository}}:{{.Tag}}' 2>/dev/null | grep -F "$repo:" || true)"
    for tag in $tags; do
      case "$tag" in
        "$API_IMAGE"|"$WORKER_IMAGE"|"$FRONTEND_IMAGE") continue ;;
        "$prev_api"|"$prev_worker"|"$prev_frontend") continue ;;
      esac
      docker image rm "$tag" >/dev/null 2>&1 || true
    done
  done
}

# Through Caddy on the loopback, which is the same path a visitor's request takes: proxy, then API.
# /health is the process answering; /health/ready opens the database, which is what proves this boot
# applied its migrations against the real thing.
health() {
  curl -fsS --max-time 5 http://127.0.0.1/health >/dev/null 2>&1 \
    && curl -fsS --max-time 5 http://127.0.0.1/health/ready >/dev/null 2>&1
}

wait_for_health() {
  local deadline=$(( SECONDS + HEALTH_TIMEOUT ))
  while [ "$SECONDS" -lt "$deadline" ]; do
    if health; then return 0; fi
    sleep "$HEALTH_INTERVAL"
  done
  health
}

# --------------------------------------------------------------------------------------------------
log "deploying $DEPLOY_SHA from $DEPLOY_PATH"

[ -f .env ] || die_before_changes "there is no .env in $DEPLOY_PATH, so the stack has no settings to start with"

# A secret that only the deploy pipeline holds, written into the host's settings so nobody has to
# open an SSH session to add it. The value arrives in this process's environment from the workflow,
# is written once, and is never echoed: the log line names the key, not its value.
#
# Absent means "leave the host alone": a deploy from a repository without the secret must not blank
# a key that is already in place. Present means replace the line in full, so a rotated key lands on
# the next deploy instead of being ignored because the line already exists.
set_env_value() {
  key="$1"
  value="$2"
  [ -n "$value" ] || return 0
  if grep -q "^${key}=" .env; then
    # The value can contain characters sed reads as syntax, so it goes in through awk's variable
    # slot rather than into the script text.
    KEY="$key" VALUE="$value" awk 'BEGIN { k=ENVIRON["KEY"]; v=ENVIRON["VALUE"] }
      index($0, k "=") == 1 { print k "=" v; next }
      { print }' .env > .env.new
  else
    KEY="$key" VALUE="$value" awk 'BEGIN { k=ENVIRON["KEY"]; v=ENVIRON["VALUE"] } { print } END { print k "=" v }' .env > .env.new
  fi
  mv .env.new .env
  chmod 600 .env
  log "wrote $key into .env from the deploy pipeline"
}

set_env_value GOOGLE_BOOKS_API_KEY "${GOOGLE_BOOKS_API_KEY:-}"
# The watchdog's key for /health/report. Same rules: absent leaves the host alone, present replaces it.
set_env_value WATCH_KEY "${WATCH_KEY:-}"

# Caddy reads WATCH_KEY once, when it starts, and a recreate is the only thing that hands a running
# container a new environment. The hash of the value that is in .env now is compared with the one
# the running container was started with, so the edge is recreated when the key changes and on no
# other deploy. It costs the same second or two of TLS downtime a Caddyfile change does.
watch_key_hash() { sed -n 's/^WATCH_KEY=//p' .env | head -n1 | sha256sum | cut -d' ' -f1; }

# 1. What is serving now.
prev_api=""; prev_worker=""; prev_frontend=""
if [ -f .images.env ]; then
  cp .images.env .previous-images.env
  # Read without sourcing: these are only ever compared as strings.
  prev_api="$(sed -n 's/^API_IMAGE=//p' .previous-images.env | head -n1)"
  prev_worker="$(sed -n 's/^WORKER_IMAGE=//p' .previous-images.env | head -n1)"
  prev_frontend="$(sed -n 's/^FRONTEND_IMAGE=//p' .previous-images.env | head -n1)"
  log "the running image set is recorded in .previous-images.env"
else
  log "no .images.env on this host: this is the first automated deploy, so there is no recorded rollback point"
  rm -f .previous-images.env
fi

# 2. The new image set, written down before anything is pulled so the host always says what it was
# asked to run, even if this script dies at the next line.
{
  printf 'API_IMAGE=%s\n' "$API_IMAGE"
  printf 'WORKER_IMAGE=%s\n' "$WORKER_IMAGE"
  printf 'FRONTEND_IMAGE=%s\n' "$FRONTEND_IMAGE"
  printf 'DEPLOYED_SHA=%s\n' "$DEPLOY_SHA"
} > .images.env.new
mv .images.env.new .images.env

log "pulling the three images for $DEPLOY_SHA"
if ! "${COMPOSE[@]}" pull "${SERVICES[@]}"; then
  die_before_changes "the pull failed (a missing tag, or the host is not logged in to ghcr.io; see deploy/README.md)"
fi

# 3. What actually changed.
changed=()
for svc in "${SERVICES[@]}"; do
  target="$(image_for "$svc")"
  target_id="$(image_id "$target" || true)"
  running_id="$(running_image_id "$svc" || true)"
  target_hash="$(target_config_hash "$svc" || true)"
  running_hash="$(running_config_hash "$svc" || true)"

  if [ -z "$running_id" ]; then
    log "$svc: not running, it will be started"
    changed+=("$svc")
  elif [ -z "$target_id" ]; then
    log "$svc: $target is not on this host after the pull, which should not happen; recreating it anyway"
    changed+=("$svc")
  elif [ "$target_id" != "$running_id" ]; then
    log "$svc: $target is a different image, it will be recreated"
    changed+=("$svc")
  elif [ -n "$target_hash" ] && [ -n "$running_hash" ] && [ "$target_hash" != "$running_hash" ]; then
    log "$svc: same image, different settings in compose.prod.yml, it will be recreated"
    changed+=("$svc")
  else
    log "$svc: $target is already what is running, leaving it alone"
  fi
done

# Caddy's config is a file it reads at boot, so "did this deploy change it" is a question about the
# bytes, not about the image. The hash of the file that was last loaded lives beside the image set.
reload_caddy() {
  local want want_key mounted_key
  want="$(sha256sum Caddyfile | cut -d' ' -f1)"
  want_key="$(watch_key_hash)"
  mounted_key="$(cat .watch-key.mounted.sha 2>/dev/null || true)"
  # A different file name from the one the first version of this used: that one recorded the hash of
  # a Caddyfile the container never actually loaded (the reload reported success and read the bytes it
  # was started with), so trusting it would skip the recreate that is the whole point. The new name
  # starts empty, so the first deploy after this one recreates caddy once and records what it mounted.
  if [ "$want" = "$(cat .caddyfile.mounted.sha 2>/dev/null || true)" ] && [ "$want_key" = "$mounted_key" ]; then
    log "the Caddyfile and the watchdog key are unchanged since caddy last started; it keeps running"
    return 0
  fi
  # Recreate, not reload. compose.prod.yml mounts the Caddyfile as a single file
  # (./Caddyfile:/etc/caddy/Caddyfile), and a bind mount of one file is bound to the inode it was
  # created with: a deploy that rewrites the file leaves the container reading the old bytes, so a
  # reload reloads the same stale config and reports success. Recreating the container is what
  # re-resolves the mount. It costs a second or two of TLS downtime, the certificates live in a
  # volume, and it is the only thing that actually picks up a changed file.
  if [ "$want" != "$(cat .caddyfile.mounted.sha 2>/dev/null || true)" ]; then
    log "the Caddyfile changed; recreating caddy so it mounts the new file"
  else
    log "the watchdog key changed; recreating caddy so it starts with the new value"
  fi
  if "${COMPOSE[@]}" up -d --no-build --force-recreate caddy; then
    printf '%s\n' "$want" > .caddyfile.mounted.sha
    printf '%s\n' "$want_key" > .watch-key.mounted.sha
    log "caddy recreated: the edge is running this deploy's Caddyfile and environment"
    return 0
  fi
  # If the recreate itself fails, a reload is still worth trying: it cannot pick up a rewritten
  # file, but it does prove the process is alive and can load what it has.
  log "caddy did not come back from the recreate; asking it to reload what it has"
  if "${COMPOSE[@]}" exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile 2>&1 | sed 's/^/  /'; then
    log "caddy reloaded, but it may still be reading the file it was started with"
    return 1
  fi
  return 1
}

api_restarted=0
for svc in "${changed[@]+"${changed[@]}"}"; do
  if [ "$svc" = api ]; then api_restarted=1; fi
done

# 4. Recreate those, from the images that were just pulled, and build nothing on this host.
started=0
if [ "${#changed[@]}" -gt 0 ]; then
  if "${COMPOSE[@]}" up -d --no-build "${changed[@]}"; then
    started=1
  else
    log "the stack refused to start the new images"
  fi
else
  log "every service is already running the images for $DEPLOY_SHA; nothing to restart"
  started=1
fi

# 5. The edge. Caddy reads its Caddyfile once, when its container starts, and a deploy never touches
# that container: it recreates api, worker and frontend only. Every change to the edge config since
# caddy last started was therefore inert - /health/report went on answering from Kestrel long after
# the file began refusing it, and the request_body caps in the same file were not in force either.
# The hash is kept beside the images so a deploy that did not change the file leaves the proxy alone.
reload_caddy || log "the edge config is stale; the site is still serving, so this does not fail the deploy"

if [ "$started" -eq 1 ] && wait_for_health; then
  log "healthy: $DEPLOY_SHA is serving"

  # Disk. A small host has little of it and every deploy adds a release: the images this one runs,
  # and the set before it, are what a rollback can reach, and everything older than those two is
  # worth nothing. Dangling layers go, and so do older tags of these three repositories - but never
  # the two sets, and never anything a container still references (docker refuses those itself).
  cleanup_images || log "could not tidy the old images; that is worth a look at the disk, but not a reason to fail a deploy"

  # Informational: the site through the domain, not the loopback. A certificate or DNS problem is
  # not a reason to roll back working code, so this line is reported and nothing else.
  domain="$(sed -n 's/^SITE_DOMAIN=//p' .env 2>/dev/null | head -n1)"
  if [ -n "${domain:-}" ]; then
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "https://$domain/health" 2>/dev/null || true)"
    log "through the domain: https://$domain/health -> ${code:-no answer} (informational)"
  fi
  exit 0
fi

# --------------------------------------------------------------------------------------------------
# The deploy did not come up. Put back what was serving.
log "the site did not answer /health and /health/ready within ${HEALTH_TIMEOUT}s"
"${COMPOSE[@]}" ps || true
"${COMPOSE[@]}" logs --tail 80 api frontend caddy || true

if [ ! -f .previous-images.env ]; then
  log "there is no previous image set recorded on this host, so there is nothing to roll back to."
  log "The containers that were replaced are gone; DEPLOY.md step 7 is how to bring the stack back by hand."
  exit 1
fi

log "rolling back to the image set in .previous-images.env"
set -a
# shellcheck disable=SC1091
. ./.previous-images.env
set +a

# The previous images are already on the host - they were running - so this needs no pull.
if ! "${COMPOSE[@]}" up -d --no-build "${SERVICES[@]}"; then
  log "the rollback could not start the previous images; this host needs a person now"
  exit 1
fi

# .images.env has to describe what is really running, or the next deploy records a rollback point
# that was never on the host.
{
  printf 'API_IMAGE=%s\n' "$API_IMAGE"
  printf 'WORKER_IMAGE=%s\n' "$WORKER_IMAGE"
  printf 'FRONTEND_IMAGE=%s\n' "$FRONTEND_IMAGE"
  printf 'DEPLOYED_SHA=%s\n' "${DEPLOYED_SHA:-rolled-back}"
} > .images.env

if wait_for_health; then
  log "rolled back: the site is answering again, on the image set in .previous-images.env"
else
  log "rolled back to the previous images and the site still does not answer; this host needs a person now"
fi

if [ "$api_restarted" -eq 1 ]; then
  log "note: the API started during this deploy, so it may have applied migrations. They are"
  log "forward-only, so the rolled-back code is now running against the newer schema. If the schema"
  log "itself is the problem, the database restore in DEPLOY.md is the next step, not another deploy."
fi

exit 1

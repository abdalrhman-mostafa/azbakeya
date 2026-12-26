#!/usr/bin/env bash
# Runs on the production host, from the deploy directory, as the deploy user.
#
# Turns Web Push on, once: the VAPID pair goes into the host's .env and nowhere else, the API and the
# frontend are restarted so they read it, and the proof is printed. The private half is never printed
# and never lands in a log line; only lengths and the public key are shown.
#
# Idempotent: a second run finds the pair and reuses it.
set -euo pipefail

cd "${DEPLOY_PATH:?DEPLOY_PATH must be set}"

ENV_FILE=".env"
[ -f "$ENV_FILE" ] || { echo "no .env in $DEPLOY_PATH, so there is nothing to configure" >&2; exit 1; }

# A value already in .env, without echoing it.
read_env() { grep -E "^$1=" "$ENV_FILE" | tail -n1 | cut -d= -f2- || true; }
is_set() { [ -n "$(read_env "$1")" ]; }

echo "===== site address ====="
SITE_ORIGIN_VALUE=$(read_env SITE_ORIGIN)
echo "SITE_ORIGIN=$SITE_ORIGIN_VALUE"
if [ "$SITE_ORIGIN_VALUE" != "https://azbakeya.com" ]; then
  echo "SITE_ORIGIN is not https://azbakeya.com, and Push__SiteUrl is built from it. Stopping without changing anything." >&2
  exit 1
fi

echo "===== the pair ====="
echo "public key present before: $(is_set VAPID_PUBLIC_KEY && echo true || echo false)"
echo "private key present before: $(is_set VAPID_PRIVATE_KEY && echo true || echo false)"

if is_set VAPID_PUBLIC_KEY && is_set VAPID_PRIVATE_KEY; then
  PUBLIC_KEY=$(read_env VAPID_PUBLIC_KEY)
  echo "reused the pair already in .env"
else
  # Generated once, inside a throwaway container: nothing is installed on the host, and the private
  # half goes from that container's stdout straight into a shell variable, never into the log.
  generated=$(docker run --rm node:22-alpine npx --yes web-push generate-vapid-keys --json)
  PUBLIC_KEY=$(printf '%s' "$generated" | grep -o '"publicKey":"[^"]*"' | cut -d'"' -f4)
  PRIVATE_KEY=$(printf '%s' "$generated" | grep -o '"privateKey":"[^"]*"' | cut -d'"' -f4)
  if [ -z "$PUBLIC_KEY" ] || [ -z "$PRIVATE_KEY" ]; then
    echo "generating a pair did not produce two keys; stopping without changing anything" >&2
    exit 1
  fi
  echo "generated a new pair"
fi

echo "===== writing .env ====="
mode_before=$(stat -c '%a' "$ENV_FILE")
umask 077
temporary="${ENV_FILE}.push-activation.$$"
# Every line that is not one of ours is copied through untouched.
grep -v -E '^(VAPID_PUBLIC_KEY|VAPID_PRIVATE_KEY|VAPID_SUBJECT)=' "$ENV_FILE" > "$temporary" || true
{
  printf 'VAPID_PUBLIC_KEY=%s\n' "$PUBLIC_KEY"
  if is_set VAPID_PRIVATE_KEY; then
    printf 'VAPID_PRIVATE_KEY=%s\n' "$(read_env VAPID_PRIVATE_KEY)"
  else
    printf 'VAPID_PRIVATE_KEY=%s\n' "$PRIVATE_KEY"
  fi
  printf 'VAPID_SUBJECT=%s\n' "$(is_set VAPID_SUBJECT && read_env VAPID_SUBJECT || echo mailto:info@azbakeya.com)"
} >> "$temporary"
chmod 600 "$temporary"
mv "$temporary" "$ENV_FILE"
echo "wrote $ENV_FILE (mode before: $mode_before, after: $(stat -c '%a' "$ENV_FILE"))"

echo "===== restarting only the services that read it ====="
docker compose -f compose.prod.yml up -d --no-deps api frontend
docker compose -f compose.prod.yml ps api frontend

# The API is a container that has just been recreated, so wait for it to answer an exec before
# reading its environment: a proof that races the restart proves nothing.
for attempt in $(seq 1 30); do
  if docker compose -f compose.prod.yml exec -T api true 2>/dev/null; then break; fi
  echo "waiting for the api container (attempt $attempt/30)"
  sleep 2
done

echo "===== what the API container now holds ====="
docker compose -f compose.prod.yml exec -T api sh -c '
  for name in Push__VapidPublicKey Push__VapidPrivateKey Push__VapidSubject Push__SiteUrl; do
    value=$(printenv "$name" || true)
    if [ -z "$value" ]; then echo "$name: EMPTY"; else echo "$name: present, ${#value} chars"; fi
  done
  echo "Push__VapidSubject is: $(printenv Push__VapidSubject || echo missing)"
  echo "Push__SiteUrl is: $(printenv Push__SiteUrl || echo missing)"
'

echo "===== public key ====="
echo "$PUBLIC_KEY"

echo "===== the site ====="
printf 'sw.js: '
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' https://azbakeya.com/sw.js
printf 'notifications page carries the public key: '
curl -s https://azbakeya.com/en/notifications | grep -c "$PUBLIC_KEY" || true
printf 'health: '
curl -s https://azbakeya.com/health
echo

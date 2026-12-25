#!/usr/bin/env bash
# Runs on the production host, from the deploy directory, as the deploy user.
#
# The cover cache is a Docker volume, and Docker creates a named volume root-owned while the site
# runs as `node`. The site proves the directory it writes to and falls back when it cannot, so
# covers are cached either way, but a cache in the container's temp directory does not survive a
# redeploy. This reads the owner, fixes it, empties the cache, loads the shop once, and shows what
# landed afterwards.
#
# It names the cover cache directory and nothing else on the host.
set -euo pipefail

cd "${DEPLOY_PATH:?DEPLOY_PATH must be set}"

# shellcheck disable=SC2317
frontend() { docker compose -f compose.prod.yml exec -T "$@"; }

echo "===== before ====="
frontend -u root frontend sh -c 'ls -ld /var/cache/azbakeya-covers; ls -la /var/cache/azbakeya-covers | head -5'
frontend frontend sh -c 'ls -ld /tmp/azbakeya-covers 2>/dev/null || echo "no temp fallback directory"'

echo "===== fixing the owner ====="
frontend -u root frontend chown -R node:node /var/cache/azbakeya-covers
frontend frontend sh -c 'ls -ld /var/cache/azbakeya-covers'

echo "===== emptying the cache, then one page load ====="
frontend -u root frontend sh -c 'find /var/cache/azbakeya-covers -mindepth 1 -maxdepth 1 -exec rm -rf {} +'
curl -s -o /dev/null -w "store page: %{http_code}\n" https://azbakeya.com/en/s/azbakeya
sleep 2

echo "===== after ====="
frontend frontend sh -c 'ls -ld /var/cache/azbakeya-covers; ls -la /var/cache/azbakeya-covers | head -8; echo -n "files: "; find /var/cache/azbakeya-covers -mindepth 1 -maxdepth 1 -type f | wc -l'

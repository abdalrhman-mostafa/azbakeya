#!/usr/bin/env bash
#
# The half of a database backup that runs on the server.
#
# .github/workflows/backup.yml sends this script's mode over SSM; nothing here is typed by hand on a
# normal day. It does three things, and only the first runs on a schedule:
#
#   backup         pg_dump the live database in custom format, refuse a dump that is empty or
#                  implausibly small, upload it as an asset on a private GitHub release, delete the
#                  local copy, and keep the newest $RETENTION releases
#   restore-test   take a fresh dump, restore it into a throwaway database, compare the row count of
#                  every table against the live database, then drop the throwaway and the dump
#   restore-newest download the newest uploaded dump and restore that one, which is what proves the
#                  artefact on GitHub is a backup and not just a file
#
# The dump holds real user data. It is only ever written to a 0700 directory as a 0600 file, it is
# deleted as soon as it is uploaded (or, in a restore test, as soon as the comparison is printed),
# and the script refuses to upload anything at all unless the repository is private.
#
# Exit status: 0 everything the mode promised happened; 1 something did not, with the reason.

set -euo pipefail

: "${DEPLOY_PATH:?DEPLOY_PATH must be set}"
: "${MODE:?MODE must be set (backup, restore-test or restore-newest)}"

RETENTION="${RETENTION:-14}"
MIN_BYTES="${MIN_BYTES:-32768}"              # an empty custom-format dump is a couple of kilobytes
WORK_DIR="${BACKUP_WORK_DIR:-$HOME/.azbakeya-backups}"
REPO="${GITHUB_REPOSITORY:?GITHUB_REPOSITORY must be set}"
TAG_PREFIX="db-backup-"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DUMP_NAME="azbakeya-$STAMP.dump"
DUMP_PATH="$WORK_DIR/$DUMP_NAME"
API="https://api.github.com"

cd "$DEPLOY_PATH"

COMPOSE=(docker compose -f compose.prod.yml)

log() { printf '%s  %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
die() { printf '%s  FAILED: %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; exit 1; }

for tool in curl python3; do
  command -v "$tool" >/dev/null 2>&1 || die "$tool is missing on this host; the backup cannot run"
done

# --- the GitHub side ----------------------------------------------------------------------------

api() { # api <method> <path> [json-body] -> response body on stdout
  local method="$1" path="$2" body="${3:-}"
  local args=(-sS -X "$method" -H "Authorization: Bearer $GH_TOKEN"
    -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28")
  if [ -n "$body" ]; then
    args+=(-H "Content-Type: application/json" -d "$body")
  fi
  curl "${args[@]}" "$API$path"
}

json_field() { # json_field <field> [default] - reads stdin
  python3 -c 'import json,sys
try:
    data = json.load(sys.stdin)
except Exception:
    print(sys.argv[2] if len(sys.argv) > 2 else ""); raise SystemExit(0)
value = data
for part in sys.argv[1].split("."):
    if isinstance(value, list):
        value = value[int(part)]
    elif isinstance(value, dict):
        value = value.get(part)
    else:
        value = None
        break
print("" if value is None else value)' "$1" "${2:-}"
}

require_private_repo() {
  : "${GH_TOKEN:?GH_TOKEN must be set: the dump is uploaded to a private release}"
  local private
  private="$(api GET "/repos/$REPO" | json_field private)"
  [ "$private" = "True" ] || [ "$private" = "true" ] \
    || die "repository $REPO is not private (private=$private); refusing to upload a dump that contains real user data"
  log "repository $REPO is private"
}

upload_release() {
  require_private_repo
  local tag="${TAG_PREFIX}${STAMP}" release_id upload_url
  local payload
  payload="$(python3 -c 'import json,sys
print(json.dumps({"tag_name": sys.argv[1], "name": "Database backup " + sys.argv[2],
  "body": "Automated pg_dump of the production database. Contains real user data. Do not share this release.",
  "draft": False, "prerelease": False}))' "$tag" "$STAMP")"

  release_id="$(api POST "/repos/$REPO/releases" "$payload" | json_field id)"
  [ -n "$release_id" ] || die "could not create the release $tag"
  log "created the release $tag (id $release_id)"

  # The asset is uploaded to uploads.github.com, not api.github.com, which is what the API expects
  # for binary bodies.
  local code
  code="$(curl -sS -o "$WORK_DIR/upload-response.json" -w '%{http_code}' \
    -X POST \
    -H "Authorization: Bearer $GH_TOKEN" \
    -H "Accept: application/vnd.github+json" \
    -H "Content-Type: application/octet-stream" \
    --data-binary "@$DUMP_PATH" \
    "https://uploads.github.com/repos/$REPO/releases/$release_id/assets?name=$DUMP_NAME")"
  if [ "$code" != "201" ]; then
    cat "$WORK_DIR/upload-response.json" >&2 || true
    rm -f "$WORK_DIR/upload-response.json"
    die "asset upload answered HTTP $code"
  fi
  rm -f "$WORK_DIR/upload-response.json"
  local size
  size="$(stat -c %s "$DUMP_PATH")"
  log "uploaded $DUMP_NAME ($size bytes) to the release $tag"
}

prune_releases() {
  require_private_repo
  local listing
  listing="$(api GET "/repos/$REPO/releases?per_page=100")"
  local stale
  stale="$(printf '%s' "$listing" | python3 -c 'import json,sys
keep = int(sys.argv[1]); prefix = sys.argv[2]
releases = [r for r in json.load(sys.stdin) if r.get("tag_name", "").startswith(prefix)]
releases.sort(key=lambda r: r["tag_name"], reverse=True)
for r in releases[keep:]:
    print(r["id"], r["tag_name"])' "$RETENTION" "$TAG_PREFIX")"

  local kept
  kept="$(printf '%s' "$listing" | python3 -c 'import json,sys
print(len([r for r in json.load(sys.stdin) if r.get("tag_name","").startswith(sys.argv[1])]))' "$TAG_PREFIX")"
  log "backup releases now: $kept (retention $RETENTION)"

  if [ -n "$stale" ]; then
    while read -r id tag; do
      [ -n "${id:-}" ] || continue
      api DELETE "/repos/$REPO/releases/$id" >/dev/null || die "could not delete the release $tag"
      # The tag is what actually makes a release findable, so remove it too.
      api DELETE "/repos/$REPO/git/refs/tags/$tag" >/dev/null || true
      log "pruned $tag"
    done <<<"$stale"
  fi
}

download_newest() {
  require_private_repo
  local listing asset_url asset_name
  listing="$(api GET "/repos/$REPO/releases?per_page=100")"
  asset_url="$(printf '%s' "$listing" | python3 -c 'import json,sys
prefix = sys.argv[1]
releases = [r for r in json.load(sys.stdin) if r.get("tag_name", "").startswith(prefix)]
releases.sort(key=lambda r: r["tag_name"], reverse=True)
for r in releases:
    for a in r.get("assets", []):
        if a["name"].endswith(".dump"):
            print(a["url"]); raise SystemExit(0)
print("")' "$TAG_PREFIX")"
  [ -n "$asset_url" ] || die "no uploaded dump found in $REPO (no release with a .dump asset)"

  mkdir -p "$WORK_DIR"
  chmod 700 "$WORK_DIR"
  umask 077
  # The asset URL answers 302 to a short-lived signed blob URL. Take the redirect first, then fetch
  # it without the Authorization header: the blob host rejects a request that carries both a signed
  # URL and a bearer token.
  local location
  location="$(curl -sS -o /dev/null -w '%{redirect_url}' \
    -H "Authorization: Bearer $GH_TOKEN" \
    -H "Accept: application/octet-stream" \
    "$asset_url")"
  [ -n "$location" ] || die "the newest dump did not answer with a download redirect"

  local code
  code="$(curl -sS -o "$DUMP_PATH" -w '%{http_code}' "$location")"
  [ "$code" = "200" ] || die "downloading the newest dump answered HTTP $code"
  chmod 600 "$DUMP_PATH"
  log "downloaded the newest uploaded dump: $(stat -c %s "$DUMP_PATH") bytes"
}

# --- the database ------------------------------------------------------------------------------

pg_container() {
  local id
  id="$("${COMPOSE[@]}" ps -q postgres 2>/dev/null | head -n1 || true)"
  if [ -z "$id" ]; then
    # The compose file is the documented layout, but do not fail on a renamed service: find the
    # container by image instead, so this works whichever way the host is set up.
    id="$(docker ps --format '{{.ID}} {{.Image}}' | awk 'tolower($2) ~ /postgres/ {print $1; exit}')"
  fi
  [ -n "$id" ] || die "no postgres container is running on this host"
  printf '%s' "$id"
}

pg_env() {
  # The database and role come from the container's own environment, so this script never holds a
  # copy of them that can drift from the compose file.
  local id="$1" user db
  user="$(docker exec "$id" printenv POSTGRES_USER 2>/dev/null || true)"
  db="$(docker exec "$id" printenv POSTGRES_DB 2>/dev/null || true)"
  [ -n "$user" ] || user="postgres"
  [ -n "$db" ] || die "the postgres container has no POSTGRES_DB; cannot tell which database to dump"
  printf '%s %s' "$user" "$db"
}

psql_in() { # psql_in <db> <sql>
  docker exec -i "$PG_ID" psql -U "$PG_USER" -d "$1" -tA -F'|' -v ON_ERROR_STOP=1 -c "$2"
}

table_counts() { # table_counts <db> -> "schema.table|rows" per line, every base table
  local db="$1" query
  query="$(psql_in "$db" "select string_agg(format('select %L as t, count(*) as c from %I.%I', table_schema||'.'||table_name, table_schema, table_name), ' union all ' order by table_schema||'.'||table_name) from information_schema.tables where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog','information_schema')")"
  [ -n "$query" ] || die "could not list the tables of $db"
  psql_in "$db" "$query"
}

take_dump() {
  mkdir -p "$WORK_DIR"
  chmod 700 "$WORK_DIR"
  umask 077

  log "dumping $PG_DB from container $PG_ID"
  "${COMPOSE[@]}" exec -T postgres pg_dump -U "$PG_USER" -d "$PG_DB" -Fc -Z6 >"$DUMP_PATH" \
    || die "pg_dump exited non-zero"

  local bytes tables
  bytes="$(stat -c %s "$DUMP_PATH")"
  [ "$bytes" -ge "$MIN_BYTES" ] \
    || die "the dump is $bytes bytes, under the $MIN_BYTES-byte floor; refusing to treat it as a backup"

  # A file of the right size is not the same as a readable archive: ask pg_restore to list it, and
  # require the two tables this site cannot exist without. Size alone would pass a dump of an empty
  # database that happens to be padded; this would not.
  local listing
  listing="$("${COMPOSE[@]}" exec -T postgres pg_restore -l <"$DUMP_PATH")"
  tables="$(printf '%s' "$listing" | grep -c 'TABLE DATA' || true)"
  [ "${tables:-0}" -ge 10 ] \
    || die "the archive lists $tables table-data entries; that is not this database, refusing"
  for required in 'TABLE DATA auth users' 'TABLE DATA catalog listings'; do
    printf '%s' "$listing" | grep -q "$required" \
      || die "the archive has no data for '$required'; refusing to call it a backup of this database"
  done

  chmod 600 "$DUMP_PATH"
  log "dump ready: $DUMP_NAME ($bytes bytes, $tables tables with data)"
}

# --- the restore -------------------------------------------------------------------------------

restore_and_compare() {
  local testdb="azbakeya_restore_test_$(date -u +%H%M%S)"
  local before_file="$WORK_DIR/live-before.txt"
  local after_file="$WORK_DIR/live-after.txt"
  local restored_file="$WORK_DIR/restored.txt"
  local restore_log="$WORK_DIR/restore.log"

  log "counting the live database before the restore"
  table_counts "$PG_DB" >"$before_file"

  log "creating the throwaway database $testdb"
  psql_in postgres "drop database if exists $testdb" >/dev/null
  psql_in postgres "create database $testdb" >/dev/null

  log "restoring $DUMP_NAME into $testdb"
  if ! "${COMPOSE[@]}" exec -T postgres pg_restore -U "$PG_USER" -d "$testdb" --no-owner <"$DUMP_PATH" >"$restore_log" 2>&1; then
    # pg_restore exits non-zero on warnings too; what matters is whether it printed errors.
    if grep -qE 'error:|FATAL' "$restore_log"; then
      grep -E 'error:|FATAL' "$restore_log" | head -n 20 >&2
      psql_in postgres "drop database if exists $testdb" >/dev/null || true
      die "pg_restore reported errors (see above)"
    fi
    log "pg_restore exited non-zero with warnings only; continuing"
  fi

  table_counts "$testdb" >"$restored_file"
  table_counts "$PG_DB" >"$after_file"

  log "row counts: live before the dump | restored | live now"
  local failures=0 missing=0
  while IFS='|' read -r table rows; do
    local live_now restored
    live_now="$(awk -F'|' -v t="$table" '$1 == t {print $2}' "$after_file")"
    restored="$(awk -F'|' -v t="$table" '$1 == t {print $2}' "$restored_file")"
    if [ -z "$restored" ]; then
      printf '  %-42s %8s | %8s | %8s  MISSING FROM THE RESTORE\n' "$table" "$rows" "-" "$live_now"
      missing=$((missing + 1))
    elif [ "$restored" -lt "$rows" ]; then
      printf '  %-42s %8s | %8s | %8s  FEWER ROWS THAN LIVE\n' "$table" "$rows" "$restored" "$live_now"
      failures=$((failures + 1))
    elif [ "$restored" -ne "$live_now" ]; then
      printf '  %-42s %8s | %8s | %8s  (live moved after the dump)\n' "$table" "$rows" "$restored" "$live_now"
    else
      printf '  %-42s %8s | %8s | %8s\n' "$table" "$rows" "$restored" "$live_now"
    fi
  done <"$before_file"

  local live_total restored_total
  live_total="$(awk -F'|' '{s += $2} END {print s}' "$before_file")"
  restored_total="$(awk -F'|' '{s += $2} END {print s}' "$restored_file")"
  log "totals: live $live_total rows in $(wc -l <"$before_file") tables, restored $restored_total rows in $(wc -l <"$restored_file") tables"

  for table in auth.users catalog.listings catalog.listing_daily_views chat.external_contact_clicks; do
    local l r
    l="$(awk -F'|' -v t="$table" '$1 == t {print $2}' "$before_file")"
    r="$(awk -F'|' -v t="$table" '$1 == t {print $2}' "$restored_file")"
    [ -n "$l" ] && log "main table $table: live $l, restored ${r:-missing}"
  done

  log "dropping the throwaway database $testdb"
  psql_in postgres "drop database if exists $testdb" >/dev/null || die "could not drop $testdb"
  rm -f "$before_file" "$after_file" "$restored_file" "$restore_log"

  [ "$missing" -eq 0 ] || die "$missing table(s) missing from the restore"
  [ "$failures" -eq 0 ] || die "$failures table(s) came back with fewer rows than the live database had"
  log "restore test passed: every table restored with at least as many rows as the live database had"
}

cleanup_dump() {
  if [ "${KEEP_DUMP:-0}" = "1" ]; then
    log "keeping the dump at $DUMP_PATH (KEEP_DUMP=1)"
  else
    rm -f "$DUMP_PATH"
    log "deleted the local copy at $DUMP_PATH"
  fi
}

# --- what each mode does -----------------------------------------------------------------------

PG_ID="$(pg_container)"
read -r PG_USER PG_DB <<<"$(pg_env "$PG_ID")"

case "$MODE" in
  backup)
    take_dump
    upload_release
    cleanup_dump
    prune_releases
    ;;
  restore-test)
    take_dump
    restore_and_compare
    cleanup_dump
    ;;
  restore-newest)
    download_newest
    restore_and_compare
    cleanup_dump
    ;;
  *)
    die "unknown MODE '$MODE' (backup, restore-test or restore-newest)"
    ;;
esac

log "done"

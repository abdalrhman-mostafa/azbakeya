#!/usr/bin/env bash
#
# The monthly restore drill. Run it from your own machine, never from the server.
#
# A backup nobody has restored is a file. This is the run that turns it back into a backup, and it
# has to happen somewhere the private key exists, which is your laptop and not the host: the server
# holds only the public key and cannot read what it wrote. So the drill proves four things at once,
# and it is the only thing that does:
#
#   the key in your hand is the key the backups were encrypted to
#   the newest object on the destination is intact and decryptable
#   it restores into a real PostgreSQL
#   the restored database has every row the manifest said it would
#
# Once a month, and again after anything that could break the chain: a new destination, a rotated
# key, a change to deploy/backup-db.sh, an upgrade of PostgreSQL.
#
# Usage:
#
#   export AGE_IDENTITY=$HOME/.azbakeya/backup.key     # the private key. Never copy it to the server.
#   export DRILL_S3_ENDPOINT=https://s3.eu-north-1.amazonaws.com
#   export DRILL_S3_REGION=eu-north-1
#   export DRILL_S3_BUCKET=azbakeya-backups
#   export DRILL_S3_ACCESS_KEY=...                     # a key that can read, on this machine only
#   export DRILL_S3_SECRET_KEY=...
#   export DRILL_PSQL="psql -h localhost -U postgres"   # where to restore. Any empty local server.
#   ./deploy/restore-drill.sh
#
#   ./deploy/restore-drill.sh --key db/2026/12/25/azbakeya-2026-12-25T0300Z.sql.gz.age
#   ./deploy/restore-drill.sh --keep        # leave the restored database behind to look through
#
# Optional: DRILL_EXPECT_RECIPIENT=age1... fails the run if the identity is not that key, which is
# what catches "I restored the wrong key from the password manager" before it wastes an hour.
#
# Exit status: 0 the newest backup restored and matched its manifest; 1 it did not.

set -euo pipefail

: "${AGE_IDENTITY:?AGE_IDENTITY must be the path to the age private key}"
: "${DRILL_S3_BUCKET:?DRILL_S3_BUCKET must be set}"
: "${DRILL_S3_ACCESS_KEY:?DRILL_S3_ACCESS_KEY must be set}"
: "${DRILL_S3_SECRET_KEY:?DRILL_S3_SECRET_KEY must be set}"

DRILL_S3_REGION="${DRILL_S3_REGION:-eu-north-1}"
DRILL_S3_ENDPOINT="${DRILL_S3_ENDPOINT:-https://s3.${DRILL_S3_REGION}.amazonaws.com}"
DRILL_S3_PREFIX="${DRILL_S3_PREFIX:-db}"
DRILL_PSQL="${DRILL_PSQL:-psql}"
DRILL_MAINT_DB="${DRILL_MAINT_DB:-postgres}"
WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/azbakeya-drill.XXXXXX")"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
SCRATCH="azbakeya_drill_$STAMP"
KEY=""
KEEP=0

log() { printf '%s  %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
warn() { printf '%s  WARNING: %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; }
die() { printf '%s  FAILED: %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --key) KEY="${2:-}"; shift 2 ;;
    --keep) KEEP=1; shift ;;
    -h|--help) sed -n '3,40p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown argument '$1'; --help prints what this takes" ;;
  esac
done

cleanup() {
  local status=$?
  trap - EXIT INT TERM
  if [ "$KEEP" = "1" ]; then
    [ -n "$SCRATCH_DONE" ] && log "keeping the restored database $SCRATCH (--keep)"
  elif [ -n "${SCRATCH_DONE:-}" ]; then
    $DRILL_PSQL -d "$DRILL_MAINT_DB" -q -c "drop database if exists \"$SCRATCH\"" >/dev/null 2>&1 \
      && log "dropped the restored database $SCRATCH" \
      || warn "could not drop $SCRATCH; drop it by hand when you are done looking"
  fi
  rm -rf "$WORK_DIR"
  exit "$status"
}
trap cleanup EXIT INT TERM

for tool in age gunzip curl python3; do
  command -v "$tool" >/dev/null 2>&1 || die "$tool is not installed; the drill needs it"
done
[ -f "$AGE_IDENTITY" ] || die "there is no age identity at $AGE_IDENTITY"
chmod go-rwx "$AGE_IDENTITY" 2>/dev/null || true

# The public half of the key in hand. Printed, and compared when the expected one is known, because
# the most expensive way to fail this drill is to do it with the wrong key and find out in a year.
RECIPIENT="$(age-keygen -y "$AGE_IDENTITY" 2>/dev/null || true)"
[ -n "$RECIPIENT" ] || die "$AGE_IDENTITY is not a usable age identity"
log "the identity is the key $RECIPIENT"
if [ -n "${DRILL_EXPECT_RECIPIENT:-}" ] && [ "$DRILL_EXPECT_RECIPIENT" != "$RECIPIENT" ]; then
  die "that is not the expected key ($DRILL_EXPECT_RECIPIENT); you are holding the wrong identity"
fi

s3_curl() { curl -sS --aws-sigv4 "aws:amz:${DRILL_S3_REGION}:s3" \
  --user "${DRILL_S3_ACCESS_KEY}:${DRILL_S3_SECRET_KEY}" "$@"; }
S3_BASE="${DRILL_S3_ENDPOINT%/}/$DRILL_S3_BUCKET"

s3_list() { # s3_list <prefix> -> one key per line, newest last by name
  local prefix="$1" token="" page parsed next
  while :; do
    local url="${S3_BASE}?list-type=2&max-keys=1000&prefix=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$prefix")"
    if [ -n "$token" ]; then
      url="${url}&continuation-token=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$token")"
    fi
    page="$(s3_curl "$url")" || die "listing s3://$DRILL_S3_BUCKET/$prefix failed"
    case "$page" in
      *"<ListBucketResult"*) ;;
      *) printf '%s\n' "$page" | head -c 400 >&2; die "the listing did not come back as S3 XML" ;;
    esac
    parsed="$(printf '%s' "$page" | python3 -c 'import sys,xml.etree.ElementTree as ET
root = ET.fromstring(sys.stdin.read())
def tag(e): return e.tag.split("}")[-1]
for c in root.iter():
    if tag(c) == "Contents":
        for ch in c:
            if tag(ch) == "Key": print(ch.text)
    if tag(c) == "NextContinuationToken": print("__NEXT__\t" + (c.text or ""))')"
    next="$(printf '%s\n' "$parsed" | sed -n 's/^__NEXT__\t//p' | tail -n1)"
    printf '%s\n' "$parsed" | grep -v '^__NEXT__' | grep -v '^$' || true
    [ -n "$next" ] || break
    token="$next"
  done
}

s3_get() { # s3_get <key> <path>
  local key="$1" path="$2" code
  code="$(s3_curl -o "$path" -w '%{http_code}' "${S3_BASE}/${key}")" || die "downloading $key failed"
  [ "$code" = "200" ] || die "downloading $key answered HTTP $code"
  chmod 600 "$path"
}

# --- which backup ------------------------------------------------------------------------------

if [ -z "$KEY" ]; then
  log "looking for the newest backup under s3://$DRILL_S3_BUCKET/$DRILL_S3_PREFIX/"
  KEY="$(s3_list "$DRILL_S3_PREFIX/" | grep '\.sql\.gz\.age$' | sort | tail -n1)"
  [ -n "$KEY" ] || die "there is no *.sql.gz.age object under $DRILL_S3_PREFIX/; has the backup ever run?"
fi
COUNTS_KEY="${KEY%.sql.gz.age}.counts.age"
log "drilling $KEY"

DUMP_FILE="$WORK_DIR/dump.sql.gz.age"
COUNTS_FILE="$WORK_DIR/counts.age"
s3_get "$KEY" "$DUMP_FILE"
s3_get "$COUNTS_KEY" "$COUNTS_FILE"

# --- the key really opens it -------------------------------------------------------------------

gunzip -t < <(age --decrypt --identity "$AGE_IDENTITY" "$DUMP_FILE") \
  || die "the dump did not decrypt to a valid gzip stream with this key"
log "the dump decrypts with this key"

# --- the restore --------------------------------------------------------------------------------

$DRILL_PSQL -d "$DRILL_MAINT_DB" -q -c "create database \"$SCRATCH\"" \
  || die "could not create $SCRATCH; check DRILL_PSQL and that the server is running"
SCRATCH_DONE=1
log "restoring into the local database $SCRATCH"

if ! age --decrypt --identity "$AGE_IDENTITY" "$DUMP_FILE" \
    | gunzip \
    | $DRILL_PSQL -d "$SCRATCH" -q -v ON_ERROR_STOP=1 >"$WORK_DIR/restore.log" 2>&1; then
  tail -n 20 "$WORK_DIR/restore.log" >&2
  die "the restore did not complete; the log is above"
fi
log "restored"

# --- does it hold what the manifest said --------------------------------------------------------

age --decrypt --identity "$AGE_IDENTITY" "$COUNTS_FILE" >"$WORK_DIR/manifest.txt" \
  || die "the manifest did not decrypt with this key"

counts_query="$($DRILL_PSQL -d "$SCRATCH" -tA -F'|' -c \
  "select string_agg(format('select %L as t, count(*) as c from %I.%I', table_schema||'.'||table_name, table_schema, table_name), ' union all ' order by table_schema||'.'||table_name) from information_schema.tables where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog','information_schema')")"
[ -n "$counts_query" ] || die "could not list the tables of $SCRATCH"
$DRILL_PSQL -d "$SCRATCH" -tA -F'|' -c "$counts_query" >"$WORK_DIR/restored.txt"

failures=0
missing=0
while IFS='|' read -r table rows; do
  [ -n "$table" ] || continue
  restored="$(awk -F'|' -v t="$table" '$1 == t {print $2}' "$WORK_DIR/restored.txt")"
  if [ -z "$restored" ]; then
    printf '  %-44s %8s | %8s  MISSING\n' "$table" "$rows" "-"
    missing=$((missing + 1))
  elif [ "$restored" -lt "$rows" ]; then
    printf '  %-44s %8s | %8s  FEWER ROWS THAN THE BACKUP\n' "$table" "$rows" "$restored"
    failures=$((failures + 1))
  fi
done <"$WORK_DIR/manifest.txt"

manifest_total="$(awk -F'|' '{s += $2} END {print s}' "$WORK_DIR/manifest.txt")"
manifest_tables="$(grep -c . "$WORK_DIR/manifest.txt" || true)"
restored_total="$(awk -F'|' '{s += $2} END {print s}' "$WORK_DIR/restored.txt")"

printf '\n'
printf '%s\n' "---------------- restore drill summary ----------------"
printf '  object             %s\n' "$KEY"
printf '  key                %s\n' "$RECIPIENT"
printf '  restored into      %s\n' "$SCRATCH"
printf '  manifest           %s rows in %s tables\n' "$manifest_total" "$manifest_tables"
printf '  restored           %s rows in %s tables\n' "$restored_total" "$(grep -c . "$WORK_DIR/restored.txt" || true)"
printf '  tables short       %s missing, %s with fewer rows\n' "$missing" "$failures"
if [ "$missing" -eq 0 ] && [ "$failures" -eq 0 ]; then
  printf '  verdict            THE BACKUP RESTORES\n'
else
  printf '  verdict            THE BACKUP IS NOT GOOD\n'
fi
printf '%s\n' "------------------------------------------------------"

[ "$missing" -eq 0 ] || die "$missing table(s) in the manifest are not in the restored database"
[ "$failures" -eq 0 ] || die "$failures table(s) came back with fewer rows than the manifest recorded"
log "drill passed: the newest backup decrypts with this key and restores completely"

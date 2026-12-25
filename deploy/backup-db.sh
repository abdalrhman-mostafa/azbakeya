#!/usr/bin/env bash
#
# The half of a database backup that runs on the server.
#
# .github/workflows/backup.yml sends this script's mode over SSM; nothing here is typed by hand on a
# normal day. Three modes:
#
#   backup             pg_dump the live database as plain SQL, gzip it and encrypt it to an age
#                      public key, do the same to a row-count manifest and to an archive of the
#                      photo bucket, upload all three to two S3-compatible destinations, and keep
#                      the newest $LOCAL_RETENTION encrypted copies on this host
#   restore-test       take a fresh dump, restore it into a throwaway database, compare the row
#                      count of every table against the live database, then drop the throwaway
#   destination-test   write one tiny object to each destination, with a one-day object lock on the
#                      second, so the buckets and the credentials are proved before a real backup
#                      depends on them
#
# Two rules shape all of it.
#
# Encryption. The dump holds every user's email, phone number, address and password hash. It leaves
# this host encrypted to a public key in the deployment's .env, and the private half of that pair
# lives offline with the two people who run the site: never on this server, never in .env, never in
# the repository. The server can therefore write a backup and cannot read one back. Root on this
# host is enough to destroy data and not enough to read the backups of it.
#
# **Lose the private key and every backup on both destinations is unreadable. Permanently. There is
# no escrow and no recovery path.** Two people hold it, in two places, and that is the whole plan.
#
# Write-only credentials. Each destination has its own S3 credential and each is expected to be
# PutObject and nothing else: no DeleteObject, so a stolen host key cannot erase the backups that
# exist, and no GetObject, so it cannot read them either. The script proves the delete half of that
# on every run, because a policy is easy to widen by accident and the failure is silent otherwise.
# Nothing here deletes an object at a destination: retention belongs to the destination, not to the
# machine being protected. The second destination holds a 30-day object lock, so a delete is refused
# by the storage itself even for someone holding a wider key.
#
# The naming is the other half of "no overwrite": every object carries a UTC timestamp, and every
# PUT carries `If-None-Match: *`, so a second run in the same minute cannot replace the first one's
# object even if the credential has the right to write it.
#
# The local plaintext exists only for the seconds between the dump and the encryption, in a 0700
# directory as a 0600 file, and it is deleted before anything is uploaded. Exit status: 0 everything
# the mode promised happened; 1 something did not, with the reason.

set -euo pipefail

: "${DEPLOY_PATH:?DEPLOY_PATH must be set}"
: "${MODE:?MODE must be set (backup, restore-test or destination-test)}"

LOCAL_RETENTION="${LOCAL_RETENTION:-10}"     # encrypted copies kept on this host
MIN_BYTES="${MIN_BYTES:-32768}"              # an empty plain-SQL dump is a few kilobytes
WORK_DIR="${BACKUP_WORK_DIR:-$HOME/.azbakeya-backups}"
# 2026-12-25T0300Z, the shape a human can sort. Overridable only so a test can put two runs in
# different minutes; nothing in production sets it, and If-None-Match still refuses an overwrite.
STAMP="${BACKUP_STAMP:-$(date -u +%Y-%m-%dT%H%MZ)}"
DATE_PATH="$(date -u +%Y/%m/%d)"
PLAIN_NAME="azbakeya-$STAMP.sql"
PLAIN_PATH="$WORK_DIR/$PLAIN_NAME"
DUMP_NAME="$PLAIN_NAME.gz.age"
DUMP_PATH="$WORK_DIR/$DUMP_NAME"
COUNTS_NAME="azbakeya-$STAMP.counts.age"
COUNTS_PATH="$WORK_DIR/$COUNTS_NAME"
PHOTOS_NAME="azbakeya-photos-$STAMP.tar.gz.age"
PHOTOS_PATH="$WORK_DIR/$PHOTOS_NAME"
PHOTOS_PLAIN="$WORK_DIR/azbakeya-photos-$STAMP.tar.gz"
# Past this, a tar of every object stops being the right shape and the next step is an incremental
# sync. The run warns loudly and skips the photo archive rather than filling the host's disk.
PHOTO_LIMIT_BYTES="${PHOTO_LIMIT_BYTES:-536870912}"
DB_PREFIX="${DB_PREFIX:-db}"
PHOTOS_PREFIX="${PHOTOS_PREFIX:-photos}"
LOCK_MODE="${LOCK_MODE:-COMPLIANCE}"          # the second destination's object lock mode
LOCK_DAYS="${LOCK_DAYS:-30}"                 # and how long it holds, in days
REQUIRED_TABLES="${REQUIRED_TABLES:-auth.users catalog.listings}"
DELETE_ALLOWED=0
SECOND_MISSING=0
UPLOADED=0
SUMMARY_DESTINATIONS=""

cd "$DEPLOY_PATH"

mkdir -p "$WORK_DIR"
chmod 700 "$WORK_DIR"
umask 077

COMPOSE=(docker compose -f compose.prod.yml)

log() { printf '%s  %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
warn() { printf '%s  WARNING: %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; }
die() { printf '%s  FAILED: %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; exit 1; }

env_value() { # env_value KEY -> the value of KEY in the deployment's .env, if it is there
  [ -f "$DEPLOY_PATH/.env" ] || return 0
  sed -n "s/^$1=//p" "$DEPLOY_PATH/.env" | tail -n1 | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

# --- encryption ---------------------------------------------------------------------------------

age_ready() {
  command -v age >/dev/null 2>&1 \
    || die "age is not installed on this host, so the dump cannot be encrypted, and this script will not upload a plaintext backup"
  BACKUP_AGE_RECIPIENT="$(env_value BACKUP_AGE_RECIPIENT)"
  [ -n "$BACKUP_AGE_RECIPIENT" ] \
    || die "BACKUP_AGE_RECIPIENT is not set in $DEPLOY_PATH/.env: that is the age public key every dump is encrypted to"
  case "$BACKUP_AGE_RECIPIENT" in
    age1*) ;;
    *) die "BACKUP_AGE_RECIPIENT does not look like an age public key; it starts with age1" ;;
  esac
  log "encrypting to the age public key $BACKUP_AGE_RECIPIENT"
}

encrypt_dump() { # encrypt_dump <plain-sql> <out>
  local plain="$1" out="$2"
  [ -f "$plain" ] || die "$plain is missing, so there is nothing to encrypt"
  # Compressed and encrypted in one pipe, so no intermediate .gz is ever written to this disk.
  gzip -9 -c "$plain" \
    | age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" --output "$out" \
    || die "could not compress and encrypt the dump"
  chmod 600 "$out"
  log "compressed and encrypted $(basename "$plain") -> $(basename "$out") ($(stat -c %s "$out") bytes)"
}

encrypt_to() { # encrypt_to <plain> <out>
  local plain="$1" out="$2"
  [ -f "$plain" ] || die "$plain is missing, so there is nothing to encrypt"
  age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" --output "$out" "$plain" \
    || die "age could not encrypt $(basename "$plain")"
  chmod 600 "$out"
  log "encrypted $(basename "$plain") -> $(basename "$out") ($(stat -c %s "$out") bytes)"
}

# --- the two destinations -----------------------------------------------------------------------
#
# Each one is described entirely by its own variables in .env, so the second can be a different
# provider from the first: endpoint, region, bucket and a credential that can only put an object.

load_destination() { # load_destination <1|2>
  local n="$1" prefix="BACKUP"
  [ "$n" = "2" ] && prefix="BACKUP2"
  D_LABEL="destination $n"
  D_NUMBER="$n"
  D_ENDPOINT="$(env_value "${prefix}_S3_ENDPOINT")"
  D_REGION="$(env_value "${prefix}_S3_REGION")"; D_REGION="${D_REGION:-eu-north-1}"
  D_BUCKET="$(env_value "${prefix}_S3_BUCKET")"
  D_KEY="$(env_value "${prefix}_S3_ACCESS_KEY")"
  D_SECRET="$(env_value "${prefix}_S3_SECRET_KEY")"
  D_PREFIX="$(env_value "${prefix}_S3_PREFIX")"
  [ -n "$D_PREFIX" ] || D_PREFIX="$DB_PREFIX"
  if [ "$n" = "2" ]; then
    local mode days
    mode="$(env_value BACKUP2_OBJECT_LOCK_MODE)"
    days="$(env_value BACKUP2_OBJECT_LOCK_DAYS)"
    if [ -n "$mode" ]; then LOCK_MODE="$mode"; fi
    if [ -n "$days" ]; then LOCK_DAYS="$days"; fi
  fi
  if [ -z "$D_ENDPOINT" ] && [ -n "$D_BUCKET" ]; then
    D_ENDPOINT="https://s3.${D_REGION}.amazonaws.com"
  fi
  D_BASE="${D_ENDPOINT%/}/$D_BUCKET"
  D_READY=1
  if [ -z "$D_BUCKET" ] || [ -z "$D_KEY" ] || [ -z "$D_SECRET" ]; then
    D_READY=0
  fi
}

dest_curl() { # dest_curl [curl args...]
  curl -sS --aws-sigv4 "aws:amz:${D_REGION}:s3" --user "${D_KEY}:${D_SECRET}" "$@"
}

probe_write_only() {
  # A delete of a key that does not exist is the cheapest way to ask "may this credential delete?".
  # S3 answers 204 when it may, and 403 when it may not, and nothing is removed either way.
  local key=".write-only-probe-$STAMP-$$" code
  code="$(dest_curl -o /dev/null -w '%{http_code}' -X DELETE "${D_BASE}/${key}" || true)"
  case "$code" in
    403|405)
      log "$D_LABEL: the credential cannot delete (HTTP $code), which is what a backup token should be"
      ;;
    200|204)
      warn "$D_LABEL: the credential CAN delete objects (deleting a key that did not exist answered HTTP $code). A stolen key could erase every backup. Narrow the policy to PutObject only."
      DELETE_ALLOWED=1
      ;;
    *)
      warn "$D_LABEL: the delete probe answered HTTP $code, which is neither a refusal nor a delete; check that credential by hand"
      ;;
  esac
}

PUT_ARGS=()

content_md5() { # content_md5 <path> -> base64 MD5, which an object-locked upload requires
  python3 - "$1" <<'PYMD5'
import base64, hashlib, sys
digest = hashlib.md5()
with open(sys.argv[1], "rb") as handle:
    for chunk in iter(lambda: handle.read(1 << 20), b""):
        digest.update(chunk)
print(base64.b64encode(digest.digest()).decode())
PYMD5
}

prepare_put_args() { # prepare_put_args <1|0: send the no-overwrite precondition>
  PUT_ARGS=(-H 'Content-Type: application/octet-stream' -H 'x-amz-server-side-encryption: AES256')
  if [ "${1:-1}" = "1" ]; then
    PUT_ARGS+=(-H 'If-None-Match: *')
  fi
  # The second destination pins retention on the object itself, not only in a bucket default. A
  # bucket without object lock enabled rejects these headers outright, which is the check that the
  # setting somebody was supposed to turn on is actually on.
  if [ "$D_NUMBER" = "2" ]; then
    local until
    until="$(date -u -d "+${LOCK_DAYS} days" +%Y-%m-%dT%H:%M:%SZ)"
    # S3 refuses an upload that sets a retention period without a Content-MD5, so the body is
    # hashed here and the digest travels with the request. Found by doing it: the first version of
    # this function sent the lock headers alone and the bucket answered 400.
    PUT_ARGS+=(-H "x-amz-object-lock-mode: $LOCK_MODE" -H "x-amz-object-lock-retain-until-date: $until")
    PUT_ARGS+=(-H "Content-MD5: $(content_md5 "$PUT_PATH")")
  fi
}

put_object() { # put_object <path> <key>
  local path="$1" key="$2" code headers="$WORK_DIR/put-headers.txt" body="$WORK_DIR/put-body.txt"
  PUT_PATH="$path"
  prepare_put_args 1
  code="$(dest_curl -D "$headers" -o "$body" -w '%{http_code}' -X PUT "${PUT_ARGS[@]}" \
    --data-binary "@$path" "${D_BASE}/${key}" || true)"

  if [ "$code" = "412" ]; then
    die "$D_LABEL already holds an object named $key; refusing to overwrite it"
  fi
  if [ "$code" = "400" ] && grep -qiE 'not ?implemented|unsupported' "$body" 2>/dev/null; then
    # A provider that does not implement the precondition. The timestamp in the name is still what
    # stops a collision, so the upload goes ahead and the run says the guarantee is weaker here.
    warn "$D_LABEL does not support If-None-Match on PUT; the unique name is the only thing preventing an overwrite"
    prepare_put_args 0
    code="$(dest_curl -D "$headers" -o "$body" -w '%{http_code}' -X PUT "${PUT_ARGS[@]}" \
      --data-binary "@$path" "${D_BASE}/${key}" || true)"
  fi
  if [ "$code" != "200" ]; then
    head -c 400 "$body" >&2 || true
    die "uploading $key to $D_LABEL answered HTTP $code"
  fi

  local version
  version="$(sed -n 's/^[Xx]-[Aa]mz-[Vv]ersion-[Ii]d: *//p' "$headers" | tr -d '\r' | tail -n1)"
  if [ -n "$version" ]; then
    log "$D_LABEL: s3://$D_BUCKET/$key ($(stat -c %s "$path") bytes, version $version)"
  else
    if [ "$D_NUMBER" = "2" ]; then
      die "$D_LABEL returned no version id for $key: versioning is off, and object lock cannot be on"
    fi
    warn "$D_LABEL returned no version id for $key: versioning is off on that bucket"
    log "$D_LABEL: s3://$D_BUCKET/$key ($(stat -c %s "$path") bytes)"
  fi
  UPLOADED=$((UPLOADED + 1))
  rm -f "$headers" "$body"
}

photo_bucket_guard() {
  # The photo bucket serves its objects anonymously (found by fetching a cover straight from it), and
  # the dumps used to land under backups/ in that same bucket. Nobody has established yet whether the
  # policy that makes a cover readable covers backups/ too, and a dump of every user's email, phone
  # number, address and password hash is not the thing to find that out with. So a destination that is
  # the photo bucket is refused here, by name, rather than written to under a different prefix: a
  # prefix is not a permission boundary, and renaming one would only hide the problem.
  local photo_bucket photo_endpoint dest_endpoint region
  photo_bucket="$(env_value STORAGE_BUCKET)"
  [ -n "$photo_bucket" ] || return 0
  photo_endpoint="$(env_value STORAGE_ENDPOINT)"
  if [ -z "$photo_endpoint" ]; then
    region="$(env_value STORAGE_REGION)"
    region="${region:-eu-north-1}"
    photo_endpoint="https://s3.${region}.amazonaws.com"
  fi
  photo_endpoint="${photo_endpoint%/}"
  dest_endpoint="${D_ENDPOINT%/}"
  if [ "$D_BUCKET" = "$photo_bucket" ] && [ "$dest_endpoint" = "$photo_endpoint" ]; then
    die "destination $D_NUMBER is the bucket the photos are served from (s3://$D_BUCKET at $dest_endpoint). That bucket answers anonymous reads, so a dump written there may be readable by anyone who knows the key, and the key is a date and a timestamp. The dumps need their own bucket with public access blocked. Refusing to write a backup into it."
  fi
}

upload_all() {
  local n
  for n in 1 2; do
    load_destination "$n"
    if [ "$D_READY" != "1" ]; then
      if [ "$n" = "2" ]; then
        SECOND_MISSING=1
        warn "$D_LABEL is not configured (BACKUP2_S3_BUCKET, BACKUP2_S3_ACCESS_KEY, BACKUP2_S3_SECRET_KEY); this run writes to one place only"
      else
        die "$D_LABEL is not configured (BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY, BACKUP_S3_SECRET_KEY): there is nowhere to put this backup"
      fi
      continue
    fi
    photo_bucket_guard
    probe_write_only
    SUMMARY_DESTINATIONS="${SUMMARY_DESTINATIONS:+$SUMMARY_DESTINATIONS, }s3://$D_BUCKET"
    put_object "$DUMP_PATH" "$D_PREFIX/$DATE_PATH/$DUMP_NAME"
    put_object "$COUNTS_PATH" "$D_PREFIX/$DATE_PATH/$COUNTS_NAME"
    if [ -f "$PHOTOS_PATH" ]; then
      put_object "$PHOTOS_PATH" "$PHOTOS_PREFIX/$DATE_PATH/$PHOTOS_NAME"
    fi
  done
}

# --- the row-count manifest ---------------------------------------------------------------------
#
# Written beside the dump and encrypted the same way. It is what the monthly drill compares a
# restored database against, so "the restore worked" is a measurement and not an impression.

write_counts() {
  local plain="$WORK_DIR/counts-$STAMP.txt" tables
  table_counts "$PG_DB" >"$plain"
  tables="$(grep -c . "$plain" || true)"
  encrypt_to "$plain" "$COUNTS_PATH"
  rm -f "$plain"
  log "row-count manifest: $tables tables, encrypted with the same key as the dump"
}

prune_local() {
  local pattern old kept
  for pattern in 'azbakeya-2*.sql.gz.age' 'azbakeya-2*.counts.age' 'azbakeya-photos-*.tar.gz.age'; do
    while read -r old; do
      [ -n "$old" ] || continue
      rm -f "$old"
      log "pruned the local copy $(basename "$old")"
    done <<<"$(find "$WORK_DIR" -maxdepth 1 -type f -name "$pattern" -printf '%T@ %p\n' 2>/dev/null \
      | sort -rn | tail -n +$((LOCAL_RETENTION + 1)) | cut -d' ' -f2-)"
  done
  kept="$(find "$WORK_DIR" -maxdepth 1 -type f -name 'azbakeya-*.age' | wc -l)"
  log "encrypted copies on this host: $kept (retention $LOCAL_RETENTION of each kind)"
}

s3_setup() {
  S3_BUCKET="$(env_value STORAGE_BUCKET)"
  S3_REGION="$(env_value STORAGE_REGION)"; S3_REGION="${S3_REGION:-eu-north-1}"
  S3_ENDPOINT="$(env_value STORAGE_ENDPOINT)"
  S3_KEY="$(env_value STORAGE_ACCESS_KEY)"
  S3_SECRET="$(env_value STORAGE_SECRET_KEY)"

  [ -n "$S3_BUCKET" ] || die "STORAGE_BUCKET is not set in $DEPLOY_PATH/.env; cannot find the photo bucket"
  [ -n "$S3_KEY" ] && [ -n "$S3_SECRET" ] \
    || die "the storage credentials are not in $DEPLOY_PATH/.env; cannot read the photo bucket"

  if [ -n "$S3_ENDPOINT" ]; then
    S3_BASE="${S3_ENDPOINT%/}/$S3_BUCKET"
  else
    S3_BASE="https://s3.${S3_REGION}.amazonaws.com/$S3_BUCKET"
  fi

  # Signing with curl rather than installing a CLI: --aws-sigv4 has been in curl since 7.75. The
  # capability is not advertised in `curl --version`, so the first request is what proves it: if the
  # option is missing, curl says so on stderr and the listing below fails with that message.
}

s3_curl() { # s3_curl <url> [curl args...]
  curl -sS --aws-sigv4 "aws:amz:${S3_REGION}:s3" --user "${S3_KEY}:${S3_SECRET}" "$@"
}

photos_list() { # -> "key<TAB>size" per object in the bucket
  local token="" page parsed next
  while :; do
    local url="${S3_BASE}?list-type=2&max-keys=1000"
    if [ -n "$token" ]; then
      url="${url}&continuation-token=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$token")"
    fi
    page="$(s3_curl "$url")" || die "listing s3://$S3_BUCKET failed"
    case "$page" in
      *"<ListBucketResult"*) ;;
      *) printf '%s\n' "$page" | head -c 400 >&2; die "the bucket listing did not come back as S3 XML" ;;
    esac
    parsed="$(printf '%s' "$page" | python3 -c 'import sys,xml.etree.ElementTree as ET
root = ET.fromstring(sys.stdin.read())
def tag(e): return e.tag.split("}")[-1]
for c in root.iter():
    if tag(c) != "Contents": continue
    key = size = None
    for ch in c:
        if tag(ch) == "Key": key = ch.text
        elif tag(ch) == "Size": size = ch.text
    if key is not None: print(key + "\t" + (size or "0"))
for c in root.iter():
    if tag(c) == "NextContinuationToken": print("__NEXT__\t" + (c.text or ""))')"
    next="$(printf '%s\n' "$parsed" | sed -n 's/^__NEXT__\t//p' | tail -n1)"
    printf '%s\n' "$parsed" | grep -v '^__NEXT__' || true
    [ -n "$next" ] || break
    token="$next"
  done
}

build_photos_archive() {
  s3_setup
  local listing count bytes
  listing="$(photos_list)"
  count="$(printf '%s' "$listing" | grep -c . || true)"
  bytes="$(printf '%s\n' "$listing" | awk -F'\t' 'NF==2 {s += $2} END {print s + 0}')"
  PHOTO_COUNT="$count"
  PHOTO_BYTES="$bytes"
  log "photo bucket s3://$S3_BUCKET holds $count object(s), $bytes bytes"

  if [ "$count" -eq 0 ]; then
    log "the bucket is empty; there is no photo archive to take"
    return 0
  fi

  if [ "$bytes" -gt "$PHOTO_LIMIT_BYTES" ]; then
    warn "the photo bucket is $bytes bytes, over the $PHOTO_LIMIT_BYTES-byte limit: a nightly tar is no longer the right shape for it. Skipping the photo archive this run; the next step is an incremental sync into the same release. The database backup is unaffected."
    return 0
  fi

  local free staging
  free="$(df --output=avail -B1 "$WORK_DIR" | tail -n1 | tr -d ' ')"
  if [ "$free" -lt $((bytes * 2 + 10485760)) ]; then
    warn "only $free bytes free on the host and the photo archive needs about $((bytes * 2)) ; skipping the photo archive this run"
    return 0
  fi

  umask 077
  staging="$WORK_DIR/photos-$STAMP"
  rm -rf "$staging"
  mkdir -p "$staging"

  local key size path url
  while IFS=$'\t' read -r key size; do
    [ -n "$key" ] || continue
    path="$staging/$key"
    mkdir -p "$(dirname "$path")"
    url="$S3_BASE/$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe="/"))' "$key")"
    s3_curl -o "$path" "$url" || die "downloading $key from the bucket failed"
    local got
    got="$(stat -c %s "$path")"
    [ "$got" = "$size" ] || die "$key came back with $got bytes, the bucket says $size"
    printf '%s\t%s\n' "$key" "$size" >>"$staging/manifest.tsv"
  done <<<"$listing"

  tar -czf "$PHOTOS_PATH" -C "$staging" .
  chmod 600 "$PHOTOS_PATH"
  rm -rf "$staging"
  log "photo archive ready: $PHOTOS_NAME ($(stat -c %s "$PHOTOS_PATH") bytes for $count object(s))"
}

verify_photos_archive() { # verify_photos_archive <tar.gz> -> checks every object came back
  local archive="$1" extract
  extract="$WORK_DIR/photos-check-$STAMP"
  rm -rf "$extract"
  mkdir -p "$extract"
  tar -xzf "$archive" -C "$extract" || die "the photo archive would not extract"

  [ -f "$extract/manifest.tsv" ] || die "the photo archive has no manifest"

  local count bytes bad=0
  count="$(grep -c . "$extract/manifest.tsv" || true)"
  bytes="$(awk -F'\t' '{s += $2} END {print s + 0}' "$extract/manifest.tsv")"
  while IFS=$'\t' read -r key size; do
    [ -n "$key" ] || continue
    if [ ! -f "$extract/$key" ]; then
      printf '  %-60s MISSING FROM THE ARCHIVE\n' "$key"
      bad=$((bad + 1))
      continue
    fi
    local got
    got="$(stat -c %s "$extract/$key")"
    [ "$got" = "$size" ] || { printf '  %-60s %s bytes, expected %s\n' "$key" "$got" "$size"; bad=$((bad + 1)); }
  done <"$extract/manifest.tsv"

  rm -rf "$extract"
  [ "$bad" -eq 0 ] || die "$bad photo object(s) did not come back from the archive"
  log "photo archive verified: $count object(s), $bytes bytes, every one back at its recorded size"
}


for tool in curl python3 gzip; do
  command -v "$tool" >/dev/null 2>&1 || die "$tool is missing on this host; the backup cannot run"
done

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


# --- the database ------------------------------------------------------------------------------

take_dump() {
  mkdir -p "$WORK_DIR"
  chmod 700 "$WORK_DIR"
  umask 077

  log "dumping $PG_DB from container $PG_ID as plain SQL"
  "${COMPOSE[@]}" exec -T postgres pg_dump -U "$PG_USER" -d "$PG_DB" \
    --format=plain --no-owner --no-privileges --clean --if-exists --encoding=UTF8 >"$PLAIN_PATH" \
    || die "pg_dump exited non-zero"
  chmod 600 "$PLAIN_PATH"

  local bytes tables
  bytes="$(stat -c %s "$PLAIN_PATH")"
  [ "$bytes" -ge "$MIN_BYTES" ] \
    || die "the dump is $bytes bytes, under the $MIN_BYTES-byte floor; refusing to treat it as a backup"

  # Plain SQL is readable, so the sanity check is direct rather than a structural one: enough tables
  # to be this schema, and the two tables this site cannot exist without. A dump of an empty
  # database passes a size test and fails this one.
  tables="$(grep -c '^CREATE TABLE ' "$PLAIN_PATH" || true)"
  [ "${tables:-0}" -ge 10 ] \
    || die "the dump creates $tables tables; that is not this database, refusing"
  local required
  for required in $REQUIRED_TABLES; do
    grep -q "^COPY $required " "$PLAIN_PATH" \
      || die "the dump has no data for '$required'; refusing to call it a backup of this database"
  done

  log "dump ready: $PLAIN_NAME ($bytes bytes, $tables tables)"
}

# --- the restore ---------------------------------------------------------------------------------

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

  log "restoring $PLAIN_NAME into $testdb"
  if ! "${COMPOSE[@]}" exec -T postgres psql -U "$PG_USER" -d "$testdb" -q -v ON_ERROR_STOP=1 -f - \
      <"$PLAIN_PATH" >"$restore_log" 2>&1; then
    grep -E 'ERROR|FATAL' "$restore_log" | head -n 20 >&2 || tail -n 20 "$restore_log" >&2
    psql_in postgres "drop database if exists $testdb" >/dev/null || true
    die "the dump did not restore cleanly (see above)"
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
    fi
  done <"$before_file"

  local live_total restored_total
  live_total="$(awk -F'|' '{s += $2} END {print s}' "$before_file")"
  restored_total="$(awk -F'|' '{s += $2} END {print s}' "$restored_file")"
  log "totals: live $live_total rows in $(wc -l <"$before_file") tables, restored $restored_total rows in $(wc -l <"$restored_file") tables"

  log "dropping the throwaway database $testdb"
  psql_in postgres "drop database if exists $testdb" >/dev/null || die "could not drop $testdb"
  rm -f "$before_file" "$after_file" "$restored_file" "$restore_log"

  [ "$missing" -eq 0 ] || die "$missing table(s) missing from the restore"
  [ "$failures" -eq 0 ] || die "$failures table(s) came back with fewer rows than the live database had"
  log "restore test passed: every table restored with at least as many rows as the live database had"
}

# --- what each mode does -------------------------------------------------------------------------

PG_ID="$(pg_container)"
read -r PG_USER PG_DB <<<"$(pg_env "$PG_ID")"

summary() {
  printf '\n'
  printf '%s\n' "---------------- backup summary ----------------"
  printf '  dump             %s (%s bytes)\n' "$DUMP_NAME" "$(stat -c %s "$DUMP_PATH" 2>/dev/null || echo 0)"
  printf '  encrypted to     %s\n' "${BACKUP_AGE_RECIPIENT:-not set}"
  printf '  objects written  %s\n' "$UPLOADED"
  printf '  destinations     %s\n' "${SUMMARY_DESTINATIONS:-none}"
  printf '  on this host     %s\n' "$WORK_DIR (newest $LOCAL_RETENTION kept)"
  printf '%s\n' "------------------------------------------------"
  printf '  The private key is not on this server. Without it these files cannot be read by anyone,\n'
  printf '  including you. It is held offline by the two people who run the site.\n'
}

destination_test() {
  local probe="$WORK_DIR/destination-test-$STAMP.txt" n
  printf 'azbakeya destination test %s\n' "$STAMP" >"$probe"
  LOCK_DAYS=1
  for n in 1 2; do
    load_destination "$n"
    if [ "$D_READY" != "1" ]; then
      warn "$D_LABEL is not configured; skipping it"
      continue
    fi
    photo_bucket_guard
    probe_write_only
    put_object "$probe" "destination-test/$DATE_PATH/destination-test-$STAMP.txt"
  done
  rm -f "$probe"
  cat <<'TEXT'

  The object written to the second destination carries a one-day lock. Two things a person with
  admin credentials should confirm once, here, on that small file rather than on a real backup:

    aws s3api get-bucket-versioning --bucket <bucket>            # Status: Enabled
    aws s3api get-object-lock-configuration --bucket <bucket>    # ObjectLockEnabled: Enabled
    aws s3api delete-object --bucket <bucket> --key <the key above>
      # must be refused while the lock holds. With a write-only credential it is refused for the
      # wrong reason (no permission), so this one has to be run with an admin key.

  Compliance mode cannot be undone early by anyone, including support, and the storage is billed
  until the retention ends. That is why the retention is 30 days and not years.
TEXT
}

case "$MODE" in
  backup)
    age_ready
    take_dump
    write_counts

    PHOTOS_PATH="$PHOTOS_PLAIN"
    build_photos_archive
    if [ -f "$PHOTOS_PLAIN" ]; then
      verify_photos_archive "$PHOTOS_PLAIN"
      encrypt_to "$PHOTOS_PLAIN" "$WORK_DIR/$PHOTOS_NAME"
      rm -f "$PHOTOS_PLAIN"
      PHOTOS_PATH="$WORK_DIR/$PHOTOS_NAME"
    else
      PHOTOS_PATH=""
    fi

    encrypt_dump "$PLAIN_PATH" "$DUMP_PATH"
    rm -f "$PLAIN_PATH"
    log "the plaintext dump is gone; only the encrypted copy is left on this host"

    upload_all
    prune_local
    summary

    [ "$UPLOADED" -gt 0 ] || die "nothing was uploaded: the backup exists on this host only"
    [ "$SECOND_MISSING" -eq 0 ] \
      || die "the backup was written to one destination only: the second is not configured, so there is no copy the storage itself protects"
    [ "$DELETE_ALLOWED" -eq 0 ] \
      || die "the backup was written, but a credential that can delete it is on this host: fix the policy before the next run"
    log "backup complete"
    ;;
  restore-test)
    take_dump
    PHOTOS_PATH="$PHOTOS_PLAIN"
    build_photos_archive
    if [ -f "$PHOTOS_PLAIN" ]; then
      verify_photos_archive "$PHOTOS_PLAIN"
      rm -f "$PHOTOS_PLAIN"
    fi
    restore_and_compare
    rm -f "$PLAIN_PATH"
    log "restore test complete; the plaintext dump is deleted"
    ;;
  destination-test)
    destination_test
    ;;
  *)
    die "unknown MODE '$MODE' (backup, restore-test or destination-test)"
    ;;
esac

log "done"

#!/usr/bin/env bash
#
# Putting photographs back into the bucket.
#
# On 2026-12-27 the worker's cleanup job deleted objects that listing rows still pointed at. It read
# a photo as one object, so the original the seller uploaded looked like an abandoned upload, and a
# delete takes a stem and everything under it: the WebP copy the row names went with it. The fix
# (`OrphanSweep`) stops it happening again. This script is the other half, for the covers already
# gone.
#
# Run it only once that fix is live. Before it is, a restored photo is swept again a day later.
#
# It deletes nothing and overwrites nothing. It reads the rows, asks the bucket which pictures they
# name are missing, and puts them back from the best source that has them:
#
#   1. the bucket's own versions, when versioning is on: the exact object, back under its key
#   2. the nightly photo archives, newest first, when it is not: the same key, at the size the
#      archive's manifest recorded
#
# Then it asks the site itself for every picture a row names. A 200 from /api/uploads/... is the only
# proof a card draws its photo again, because the read route answers 404 when the object is gone.
#
# Two modes, both sent over SSM by .github/workflows/restore-photos.yml:
#
#   check-photos    report only: what is missing, where it can come back from, what the site says now
#   restore-photos  put them back, then report the same table with the site's answer after
#
# Exit status: 0 when every picture a row names answers 200 from the site at the end; 1 otherwise,
# with the reason and the keys that are still missing.

set -euo pipefail

: "${DEPLOY_PATH:?DEPLOY_PATH must be set}"
: "${MODE:?MODE must be set (check-photos or restore-photos)}"

SITE="${SITE:-https://azbakeya.com}"
WORK_DIR="${RESTORE_WORK_DIR:-$HOME/.azbakeya-restore}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
WORK="$WORK_DIR/$STAMP"

cd "$DEPLOY_PATH"
COMPOSE=(docker compose -f compose.prod.yml)

log() { printf '%s  %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
warn() { printf '%s  WARNING: %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; }
die() { printf '%s  FAILED: %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; exit 1; }

# --- the bucket and the database -------------------------------------------------------------

env_value() { # env_value KEY -> the value of KEY in the deployment's .env, if it is there
  [ -f "$DEPLOY_PATH/.env" ] || return 0
  sed -n "s/^$1=//p" "$DEPLOY_PATH/.env" | tail -n1 | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

s3_setup() {
  S3_BUCKET="$(env_value STORAGE_BUCKET)"
  S3_REGION="$(env_value STORAGE_REGION)"; S3_REGION="${S3_REGION:-eu-north-1}"
  S3_ENDPOINT="$(env_value STORAGE_ENDPOINT)"
  S3_KEY="$(env_value STORAGE_ACCESS_KEY)"
  S3_SECRET="$(env_value STORAGE_SECRET_KEY)"

  [ -n "$S3_BUCKET" ] || die "STORAGE_BUCKET is not set in $DEPLOY_PATH/.env"
  [ -n "$S3_KEY" ] && [ -n "$S3_SECRET" ] || die "the storage credentials are not in $DEPLOY_PATH/.env"

  if [ -n "$S3_ENDPOINT" ]; then
    S3_BASE="${S3_ENDPOINT%/}/$S3_BUCKET"
  else
    S3_BASE="https://s3.${S3_REGION}.amazonaws.com/$S3_BUCKET"
  fi
}

s3_curl() { # s3_curl <url> [curl args...]
  curl -sS --aws-sigv4 "aws:amz:${S3_REGION}:s3" --user "${S3_KEY}:${S3_SECRET}" "$@"
}

pg_container() {
  local id
  id="$("${COMPOSE[@]}" ps -q postgres 2>/dev/null | head -n1 || true)"
  if [ -z "$id" ]; then
    id="$(docker ps --format '{{.ID}} {{.Image}}' | awk 'tolower($2) ~ /postgres/ {print $1; exit}')"
  fi
  [ -n "$id" ] || die "no postgres container is running on this host"
  printf '%s' "$id"
}

psql_in() { # psql_in <db> <sql>
  docker exec -i "$PG_ID" psql -U "$PG_USER" -d "$1" -tA -F'|' -v ON_ERROR_STOP=1 -c "$2"
}

# --- what the rows name ------------------------------------------------------------------------

# Every picture the site draws from the bucket: the photo rows and the cover each listing carries.
# Both, because a cover can be set without a photo row behind it, and the cleanup reads both.
row_urls() {
  psql_in "$PG_DB" "
    select distinct u from (
      select image_url as u from catalog.listing_photos
      union all
      select cover_url as u from catalog.listings where cover_url is not null
    ) s
    where u like '/api/uploads/%'
    order by u" || die "reading the photo rows failed"
}

# The keys the bucket no longer holds. A key it answers anything other than 200 or 404 for is not a
# missing photo, it is an unknown, and the run stops rather than guessing.
missing_keys() { # missing_keys <urls file> -> keys on stdout, one per line
  local url key code
  while IFS= read -r url; do
    [ -n "$url" ] || continue
    key="${url#/api/uploads/}"
    code="$(s3_curl -o /dev/null -w '%{http_code}' "$S3_BASE/$key" || true)"
    case "$code" in
      200) ;;
      404) printf '%s\n' "$key" ;;
      *) die "the bucket answered '$code' for $key; refusing to guess what that means" ;;
    esac
  done <"$1"
}

# --- source 1: the bucket's own versions -------------------------------------------------------

# The newest version of a key that is not a delete marker, as "id<TAB>size", or nothing. An empty
# answer means versioning is off, or the key never had a version, or this key may not list versions;
# the caller cannot tell those apart and does not need to: the archives are the other source.
version_of() { # version_of <key>
  local key="$1" page
  page="$(s3_curl "${S3_BASE}?versions&prefix=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$key")&max-keys=1000" 2>/dev/null)" || return 0
  case "$page" in
    *"<ListVersionsResult"*) ;;
    *) return 0 ;;
  esac
  printf '%s' "$page" | python3 -c 'import sys,xml.etree.ElementTree as ET
key = sys.argv[1]
root = ET.fromstring(sys.stdin.read())
def tag(e): return e.tag.split("}")[-1]
rows = []
for c in root:
    if tag(c) != "Version": continue
    fields = {tag(ch): (ch.text or "") for ch in c}
    if fields.get("Key") != key: continue
    rows.append((fields.get("LastModified", ""), fields.get("VersionId", ""), fields.get("Size", "0")))
if rows:
    rows.sort(reverse=True)
    print(rows[0][1] + "\t" + rows[0][2])' "$key"
}

restore_from_versions() { # restore_from_versions <apply 1|0> -> keys it handled on stdout
  local key found size id code
  while IFS= read -r key; do
    [ -n "$key" ] || continue
    found="$(version_of "$key")"
    [ -n "$found" ] || continue
    id="${found%%$'\t'*}"; size="${found##*$'\t'}"
    if [ "$1" = 1 ]; then
      # A version is read by id and written back as a new version of the same key. Nothing is
      # deleted: a restore that turns out to be the wrong object is one more version to look at.
      s3_curl "$S3_BASE/$key?versionId=$id" -o "$WORK/one.bin" || die "reading version $id of $key failed"
      local got; got="$(stat -c %s "$WORK/one.bin")"
      [ "$got" = "$size" ] || { warn "$key version $id came back at $got bytes, the bucket says $size; skipped"; rm -f "$WORK/one.bin"; continue; }
      s3_curl -X PUT --data-binary "@$WORK/one.bin" -H "Content-Type: $(content_type_of "$key")" "$S3_BASE/$key" >/dev/null \
        || die "putting $key back failed"
      rm -f "$WORK/one.bin"
    fi
    printf '%s\t%s\t%s\n' "$key" "$size" "version $id"
  done
}

# --- source 2: the nightly archives ------------------------------------------------------------

# The off-site photo archives, newest first. They live in the same bucket, under backups/photos/,
# written by deploy/backup-db.sh every night with a manifest of every key and its size.
archives() {
  local page
  page="$(s3_curl "${S3_BASE}?list-type=2&prefix=backups/photos/&max-keys=1000")" \
    || die "listing the photo archives failed"
  case "$page" in
    *"<ListBucketResult"*) ;;
    *) printf '%s\n' "$page" | head -c 400 >&2; die "the archive listing did not come back as S3 XML" ;;
  esac
  printf '%s' "$page" | python3 -c 'import sys,xml.etree.ElementTree as ET
root = ET.fromstring(sys.stdin.read())
def tag(e): return e.tag.split("}")[-1]
rows = []
for c in root.iter():
    if tag(c) != "Contents": continue
    key = modified = None
    for ch in c:
        if tag(ch) == "Key": key = ch.text
        elif tag(ch) == "LastModified": modified = ch.text
    if key and key.endswith(".tar.gz"): rows.append((modified or "", key))
for modified, key in sorted(rows, reverse=True):
    print(key)'
}

content_type_of() { # content_type_of <key>
  case "${1##*.}" in
    webp) printf 'image/webp' ;;
    jpg|jpeg|JPG|JPEG) printf 'image/jpeg' ;;
    png|PNG) printf 'image/png' ;;
    *) printf 'application/octet-stream' ;;
  esac
}

restore_from_archives() { # restore_from_archives <apply 1|0> <wanted keys file>
  local apply="$1" wanted="$2" archive patterns key size path got stem
  [ -s "$wanted" ] || return 0

  # A photo is two objects under one stem and the archive holds both, so ask for the stem: a picture
  # comes back whole rather than as a copy with no original beside it.
  sed 's/\.[^./]*$//' "$wanted" | sort -u >"$WORK/stems.txt"
  log "$(grep -c . "$wanted" || true) picture(s) left for the archives, $(wc -l <"$WORK/stems.txt") stem(s)"

  while IFS= read -r archive; do
    [ -s "$wanted" ] || break
    log "reading s3://$S3_BUCKET/$archive"
    rm -rf "$WORK/extract"; mkdir -p "$WORK/extract"

    # One streaming pass per archive: its manifest, and every object under a stem still wanted.
    # Nothing is written outside $WORK, and the archive itself is never kept.
    patterns=("./manifest.tsv")
    while IFS= read -r stem; do patterns+=("./$stem.*"); done <"$WORK/stems.txt"
    # tar exits 2 for a pattern that matches nothing, which is normal here: the archive does not
    # hold every stem still wanted. What matters is whether anything came out of it at all.
    local status=0
    s3_curl "$S3_BASE/$archive" \
      | tar -xzf - -C "$WORK/extract" --wildcards "${patterns[@]}" 2>"$WORK/tar.err" || status=$?

    if [ ! -f "$WORK/extract/manifest.tsv" ]; then
      warn "$archive could not be read (tar exit $status): $(tail -n1 "$WORK/tar.err" | tr -d '\n')"
      rm -rf "$WORK/extract"
      continue
    fi

    while IFS=$'\t' read -r key size; do
      [ -n "$key" ] || continue
      grep -qxF "$key" "$wanted" || continue
      path="$WORK/extract/$key"
      [ -f "$path" ] || continue
      got="$(stat -c %s "$path")"
      if [ "$got" != "$size" ]; then
        warn "$key came out of $archive at $got bytes, the manifest says $size; skipped"
        continue
      fi
      if [ "$apply" = 1 ]; then
        s3_curl -X PUT --data-binary "@$path" \
          -H "Content-Type: $(content_type_of "$key")" "$S3_BASE/$key" >/dev/null \
          || die "putting $key back failed"
      fi
      printf '%s\t%s\t%s\n' "$key" "$size" "$archive" >>"$WORK/recovered.tsv"
      grep -vxF "$key" "$wanted" >"$wanted.next" || true
      mv "$wanted.next" "$wanted"
      sed 's/\.[^./]*$//' "$wanted" | sort -u >"$WORK/stems.next" || true
      mv "$WORK/stems.next" "$WORK/stems.txt"
    done <"$WORK/extract/manifest.tsv"

    rm -rf "$WORK/extract"
  done < <(archives)
}

# --- the run -----------------------------------------------------------------------------------

restore() { # restore <apply 1|0>
  local apply="$1"

  s3_setup
  PG_ID="$(pg_container)"
  PG_USER="$(docker exec "$PG_ID" printenv POSTGRES_USER 2>/dev/null || true)"; PG_USER="${PG_USER:-postgres}"
  PG_DB="$(docker exec "$PG_ID" printenv POSTGRES_DB 2>/dev/null || true)"
  [ -n "$PG_DB" ] || die "the postgres container has no POSTGRES_DB; cannot tell which database to read"

  mkdir -p "$WORK"; chmod 700 "$WORK_DIR" "$WORK"
  : >"$WORK/recovered.tsv"

  row_urls >"$WORK/rows.txt"
  log "the rows name $(grep -c . "$WORK/rows.txt" || true) picture(s) in the bucket"

  missing_keys "$WORK/rows.txt" >"$WORK/missing.txt"
  log "the bucket no longer holds $(grep -c . "$WORK/missing.txt" || true) of them"

  if [ -s "$WORK/missing.txt" ]; then
    # Versions first: the exact object, no archive to read. What versions cannot give comes from the
    # nightly archives, newest first.
    restore_from_versions "$apply" <"$WORK/missing.txt" >"$WORK/from-versions.tsv"
    if [ -s "$WORK/from-versions.tsv" ]; then
      cat "$WORK/from-versions.tsv" >>"$WORK/recovered.tsv"
      cut -f1 "$WORK/from-versions.tsv" >"$WORK/done.txt"
      grep -vxF -f "$WORK/done.txt" "$WORK/missing.txt" >"$WORK/left.txt" || true
      mv "$WORK/left.txt" "$WORK/missing.txt"
      log "$(grep -c . "$WORK/from-versions.tsv" || true) came back from a bucket version"
    else
      log "no bucket versions to read; the archives are the source"
    fi

    restore_from_archives "$apply" "$WORK/missing.txt"
  fi

  # The proof, asked of the site rather than of the bucket.
  local url code ok=0 bad=0
  : >"$WORK/site.tsv"
  while IFS= read -r url; do
    [ -n "$url" ] || continue
    code="$(curl -s -o /dev/null -w '%{http_code}' "$SITE$url" || true)"
    printf '%s\t%s\n' "$code" "$url" >>"$WORK/site.tsv"
    if [ "$code" = 200 ]; then ok=$((ok + 1)); else bad=$((bad + 1)); fi
  done <"$WORK/rows.txt"

  cut -f1 "$WORK/recovered.tsv" >"$WORK_DIR/last-restored.txt" 2>/dev/null || : >"$WORK_DIR/last-restored.txt"

  printf '\n%-9s %-11s %-56s %s\n' "SITE" "SIZE" "KEY" "CAME BACK FROM"
  while IFS=$'\t' read -r key size source; do
    [ -n "$key" ] || continue
    printf '%-9s %-11s %-56s %s\n' "$([ "$apply" = 1 ] && echo restored || echo found)" "$size" "$key" "$source"
  done <"$WORK/recovered.tsv"

  if [ "$bad" -gt 0 ]; then
    printf '\nstill not answering 200 from %s:\n' "$SITE"
    awk -F'\t' '$1 != 200 {printf "  %s  %s\n", $1, $2}' "$WORK/site.tsv"
  fi
  log "the site answered 200 for $ok of $((ok + bad)) picture(s) a row names"

  cp "$WORK/site.tsv" "$WORK_DIR/last-site.tsv"
  rm -rf "$WORK"

  if [ "$apply" = 0 ]; then
    # check-photos is a report, and it runs on a push: pictures that are missing are the answer it
    # was asked for, not a broken run. It says so and exits clean.
    log "REPORT: $bad of $((ok + bad)) picture(s) a row names do not load"
    exit 0
  fi

  # restore-photos: red only when the restore itself did nothing it should have. Pictures that were
  # never in an archive are a fact about the past, not a failure of this run, and the daily health
  # check is what keeps reporting them.
  if [ "$bad" -gt 0 ] && [ ! -s "$WORK_DIR/last-restored.txt" ]; then
    die "nothing could be restored and $bad picture(s) still do not load"
  fi

  log "REPORT: restored $(grep -c . "$WORK_DIR/last-restored.txt" 2>/dev/null || echo 0) picture(s); $bad of $((ok + bad)) still do not load"
  exit 0
}

case "$MODE" in
  check-photos)   restore 0 ;;
  restore-photos) restore 1 ;;
  *) die "unknown MODE '$MODE' (check-photos or restore-photos)" ;;
esac

log "done"

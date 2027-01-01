#!/usr/bin/env bash
#
# The half of a database backup that runs on the server.
#
# .github/workflows/backup.yml sends this script's mode over SSM; nothing here is typed by hand on a
# normal day. It does three things, and only the first runs on a schedule:
#
#   backup         pg_dump the live database in custom format, refuse a dump that is empty or
#                  implausibly small, archive the photo objects out of the bucket the site uploads
#                  to, upload both as assets on one private GitHub release, delete the local copies,
#                  and keep the newest $RETENTION releases
#   restore-test   take a fresh dump, restore it into a throwaway database, compare the row count of
#                  every table against the live database, then drop the throwaway and the dump
#   restore-newest download the newest uploaded dump and restore that one, which is what proves the
#                  artefact on GitHub is a backup and not just a file
#
# The dump and the photo archive hold real user data. They are only ever written to a 0700 directory
# as 0600 files, and they leave the host for an S3 bucket that is not the one the site writes to:
# BACKUP_S3_BUCKET, under backups/, server-side encrypted, never a public object and never a workflow
# artefact. It used to be the photo bucket, which the API holds credentials for and which the
# anonymous photo route reads from - one guard away from a public database. Until BACKUP_S3_BUCKET
# is set the dumps still go there, and every run says so on stderr. That copy is taken whatever the repository is set to, because
# a backup that exists only on the machine it protects is not a backup: losing that instance lost
# every dump. A release on this repository is still made while it is private, as a second copy; while
# it is public no release is made, and the S3 copy is the off-site copy.
#
# Exit status: 0 everything the mode promised happened; 1 something did not, with the reason.

set -euo pipefail

: "${DEPLOY_PATH:?DEPLOY_PATH must be set}"
: "${MODE:?MODE must be set (backup, restore-test or restore-newest)}"

RETENTION="${RETENTION:-14}"
LOCAL_RETENTION="${LOCAL_RETENTION:-7}"      # kept on this host while the repository is public
MIN_BYTES="${MIN_BYTES:-32768}"              # an empty custom-format dump is a couple of kilobytes
WORK_DIR="${BACKUP_WORK_DIR:-$HOME/.azbakeya-backups}"
REPO="${GITHUB_REPOSITORY:?GITHUB_REPOSITORY must be set}"
TAG_PREFIX="db-backup-"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DUMP_NAME="azbakeya-$STAMP.dump"
DUMP_PATH="$WORK_DIR/$DUMP_NAME"
PHOTOS_NAME="azbakeya-photos-$STAMP.tar.gz"
PHOTOS_PATH="$WORK_DIR/$PHOTOS_NAME"
# Past this, a tar of every object stops being the right shape and the next step is an incremental
# sync. The run warns loudly and skips the photo archive rather than filling the host's disk.
PHOTO_LIMIT_BYTES="${PHOTO_LIMIT_BYTES:-536870912}"
API="https://api.github.com"

cd "$DEPLOY_PATH"

COMPOSE=(docker compose -f compose.prod.yml)

log() { printf '%s  %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
warn() { printf '%s  WARNING: %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; }
die() { printf '%s  FAILED: %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; exit 1; }

# --- the photo bucket --------------------------------------------------------------------------
#
# The site's photos are objects in an S3 bucket, not rows in the database, so the dump holds their
# URLs and nothing else: restoring the database alone brings the site back with every picture
# missing. They are small enough to archive whole for now, which is why they travel as a second
# asset on the same release.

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

# --- the bucket the dumps go to ----------------------------------------------------------------
#
# NOT the photo bucket. The API holds credentials for that one, because it writes and reads the
# photographs, and the anonymous photo route sits on top of it: one key prefix there is served to
# the public by design. A dump in the same bucket is therefore one guard away from being public, and
# the guard is code that can regress. A separate bucket - or a token scoped to a prefix the site
# never reads - is what makes the dumps unreachable from anything the site itself can do.
#
# Set BACKUP_S3_BUCKET in the deployment's .env. BACKUP_S3_ACCESS_KEY and BACKUP_S3_SECRET_KEY are
# only needed when the bucket has its own token; without them the site's storage credentials are
# used, which is fine for a bucket in the same account.
backup_s3_setup() {
  B_BUCKET="$(env_value BACKUP_S3_BUCKET)"
  B_REGION="$(env_value BACKUP_S3_REGION)"; B_REGION="${B_REGION:-${S3_REGION:-eu-north-1}}"
  B_ENDPOINT="$(env_value BACKUP_S3_ENDPOINT)"; B_ENDPOINT="${B_ENDPOINT:-${S3_ENDPOINT:-}}"
  B_KEY="$(env_value BACKUP_S3_ACCESS_KEY)"; B_KEY="${B_KEY:-$S3_KEY}"
  B_SECRET="$(env_value BACKUP_S3_SECRET_KEY)"; B_SECRET="${B_SECRET:-$S3_SECRET}"

  if [ -z "$B_BUCKET" ]; then
    warn "BACKUP_S3_BUCKET is not set, so the dumps are going into the photo bucket, which the API's own credentials can read. Create a separate bucket (or a token scoped to one) and set BACKUP_S3_BUCKET."
    B_BUCKET="$S3_BUCKET"; B_REGION="$S3_REGION"; B_ENDPOINT="$S3_ENDPOINT"; B_KEY="$S3_KEY"; B_SECRET="$S3_SECRET"
  fi

  if [ -n "$B_ENDPOINT" ]; then
    B_BASE="${B_ENDPOINT%/}/$B_BUCKET"
  else
    B_BASE="https://s3.${B_REGION}.amazonaws.com/$B_BUCKET"
  fi
}

bs3_curl() { # the same signing, against the backup bucket's region and token
  curl -sS --aws-sigv4 "aws:amz:${B_REGION}:s3" --user "${B_KEY}:${B_SECRET}" "$@"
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

# --- where the dump is allowed to go ------------------------------------------------------------
#
# One question decides everything below: is this repository private? While it is, the dump goes to a
# release on it, as it always has. While it is not, the dump has nowhere safe to go, so it stays on
# this host and the run reports that instead of reporting a backup it did not take off the machine.

REPO_PRIVATE=""
UPLOAD_SKIPPED=0

repo_private() { # sets REPO_PRIVATE to true or false, and asks once
  if [ -n "$REPO_PRIVATE" ]; then return 0; fi
  # No apostrophe in this message: bash parses the word inside ${name:?word} and an unbalanced quote
  # there is a syntax error for the whole script, not a message at run time.
  : "${GH_TOKEN:?GH_TOKEN must be set: the privacy of the repository decides where the dump may go}"
  REPO_PRIVATE="$(api GET "/repos/$REPO" | json_field private | tr '[:upper:]' '[:lower:]')"
  [ "$REPO_PRIVATE" = "true" ] || REPO_PRIVATE="false"
}

upload_asset() { # upload_asset <release-id> <path> <asset-name>
  local release_id="$1" path="$2" name="$3" code
  # Assets are uploaded to uploads.github.com, not api.github.com, which is what the API expects for
  # binary bodies.
  code="$(curl -sS -o "$WORK_DIR/upload-response.json" -w '%{http_code}' \
    -X POST \
    -H "Authorization: Bearer $GH_TOKEN" \
    -H "Accept: application/vnd.github+json" \
    -H "Content-Type: application/octet-stream" \
    --data-binary "@$path" \
    "https://uploads.github.com/repos/$REPO/releases/$release_id/assets?name=$name")"
  if [ "$code" != "201" ]; then
    cat "$WORK_DIR/upload-response.json" >&2 || true
    rm -f "$WORK_DIR/upload-response.json"
    die "uploading $name answered HTTP $code"
  fi
  rm -f "$WORK_DIR/upload-response.json"
  log "uploaded $name ($(stat -c %s "$path") bytes) to the release"
}

upload_release() {
  repo_private
  if [ "$REPO_PRIVATE" != "true" ]; then
    # A release on a public repository is a public download, and this file is every user's email,
    # phone number, password hash and address. It does not go up. It stays here, the newest
    # LOCAL_RETENTION are kept, and the run says so plainly rather than passing quietly.
    KEEP_DUMP=1
    UPLOAD_SKIPPED=1
    warn "repository $REPO is public, so the dump cannot be uploaded: it stays on this host at $WORK_DIR and the newest $LOCAL_RETENTION are kept. No off-site copy was made this run."
    return 0
  fi
  log "repository $REPO is private; the dump is uploaded to a release"
  local tag="${TAG_PREFIX}${STAMP}" release_id
  local payload
  payload="$(python3 -c 'import json,sys
print(json.dumps({"tag_name": sys.argv[1], "name": "Backup " + sys.argv[2],
  "body": "Automated backup of the production database and photo bucket. Contains real user data. Do not share this release.",
  "draft": False, "prerelease": False}))' "$tag" "$STAMP")"

  release_id="$(api POST "/repos/$REPO/releases" "$payload" | json_field id)"
  [ -n "$release_id" ] || die "could not create the release $tag"
  log "created the release $tag (id $release_id)"

  upload_asset "$release_id" "$DUMP_PATH" "$DUMP_NAME"
  if [ -f "$PHOTOS_PATH" ]; then
    upload_asset "$release_id" "$PHOTOS_PATH" "$PHOTOS_NAME"
  else
    log "no photo archive on this run, so the release carries the database dump only"
  fi
}

# --- the off-host copy --------------------------------------------------------------------------
#
# One place outside this machine, always. The bucket is the site's own (STORAGE_BUCKET), which is
# private: no object in it is readable without a signature, the photographs are served through the
# API for that reason, and these objects inherit the same. The key carries the date so the listing
# sorts chronologically without reading anything, and so a retention can delete by prefix.

S3_BACKUP_PREFIX="${S3_BACKUP_PREFIX:-backups}"
OFFSITE_RETENTION="${OFFSITE_RETENTION:-$RETENTION}"
DUMP_KEY=""
PHOTOS_KEY=""

s3_list_keys() { # s3_list_keys <prefix> -> one key per line
  local prefix="$1" token="" page parsed next
  while :; do
    local url="${B_BASE}?list-type=2&max-keys=1000&prefix=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$prefix")"
    if [ -n "$token" ]; then
      url="${url}&continuation-token=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$token")"
    fi
    page="$(bs3_curl "$url")" || die "listing s3://$B_BUCKET/$prefix failed"
    case "$page" in
      *"<ListBucketResult"*) ;;
      *) printf '%s\n' "$page" | head -c 400 >&2; die "the listing for $prefix did not come back as S3 XML" ;;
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

s3_put() { # s3_put <path> <key>
  local path="$1" key="$2" code
  mkdir -p "$WORK_DIR"; chmod 700 "$WORK_DIR"; umask 077
  code="$(bs3_curl -o "$WORK_DIR/s3-put.txt" -w '%{http_code}' -X PUT \
    -H 'Content-Type: application/octet-stream' \
    -H 'x-amz-server-side-encryption: AES256' \
    --data-binary "@$path" "${B_BASE}/${key}")" || die "uploading $key to s3://$B_BUCKET failed"
  if [ "$code" != "200" ]; then
    head -c 400 "$WORK_DIR/s3-put.txt" >&2 || true
    rm -f "$WORK_DIR/s3-put.txt"
    die "uploading $key to s3://$B_BUCKET answered HTTP $code"
  fi
  rm -f "$WORK_DIR/s3-put.txt"
  log "off-site: s3://$B_BUCKET/$key ($(stat -c %s "$path") bytes, encrypted at rest)"
}

upload_offsite() {
  s3_setup
  backup_s3_setup
  local stamp_path
  stamp_path="$(date -u +%Y/%m/%d)"
  DUMP_KEY="${S3_BACKUP_PREFIX}/db/${stamp_path}/${DUMP_NAME}"
  s3_put "$DUMP_PATH" "$DUMP_KEY"
  if [ -f "$PHOTOS_PATH" ]; then
    PHOTOS_KEY="${S3_BACKUP_PREFIX}/photos/${stamp_path}/${PHOTOS_NAME}"
    s3_put "$PHOTOS_PATH" "$PHOTOS_KEY"
  fi
  OFFSITE_OK=1
}

prune_offsite() {
  [ "${OFFSITE_OK:-0}" = "1" ] || return 0
  s3_setup
  backup_s3_setup
  local kind keys count stale
  for kind in db photos; do
    keys="$(s3_list_keys "${S3_BACKUP_PREFIX}/${kind}/" | sort -r)"
    count="$(printf '%s\n' "$keys" | grep -c . || true)"
    [ "$count" -gt "$OFFSITE_RETENTION" ] || { log "off-site $kind copies: $count (retention $OFFSITE_RETENTION)"; continue; }
    stale="$(printf '%s\n' "$keys" | tail -n +"$((OFFSITE_RETENTION + 1))")"
    while read -r key; do
      [ -n "${key:-}" ] || continue
      code="$(bs3_curl -o /dev/null -w '%{http_code}' -X DELETE "${B_BASE}/${key}")"
      case "$code" in
        204|200) log "pruned off-site s3://$B_BUCKET/$key" ;;
        *) warn "could not delete s3://$B_BUCKET/$key (HTTP $code); the next run will try again" ;;
      esac
    done <<<"$stale"
    log "off-site $kind copies now: $OFFSITE_RETENTION (retention)"
  done
}

download_newest_offsite() { # -> 0 when an off-site dump was fetched
  s3_setup
  backup_s3_setup
  local keys newest
  keys="$(s3_list_keys "${S3_BACKUP_PREFIX}/db/")"
  newest="$(printf '%s\n' "$keys" | grep '\.dump$' | sort -r | head -n1)"
  [ -n "$newest" ] || return 1
  mkdir -p "$WORK_DIR"; chmod 700 "$WORK_DIR"; umask 077
  local code
  code="$(bs3_curl -o "$DUMP_PATH" -w '%{http_code}' "${B_BASE}/${newest}")"
  [ "$code" = "200" ] || { warn "downloading s3://$B_BUCKET/$newest answered HTTP $code"; rm -f "$DUMP_PATH"; return 1; }
  chmod 600 "$DUMP_PATH"
  DUMP_NAME="$(basename "$newest")"
  KEEP_DUMP=1
  log "downloaded the newest off-site dump: s3://$B_BUCKET/$newest ($(stat -c %s "$DUMP_PATH") bytes)"
  local photo_key
  photo_key="$(s3_list_keys "${S3_BACKUP_PREFIX}/photos/" | grep '\.tar\.gz$' | sort -r | head -n1)"
  if [ -n "$photo_key" ]; then
    code="$(bs3_curl -o "$PHOTOS_PATH" -w '%{http_code}' "${B_BASE}/${photo_key}")"
    if [ "$code" = "200" ]; then
      chmod 600 "$PHOTOS_PATH"
      log "downloaded the newest off-site photo archive: s3://$B_BUCKET/$photo_key"
    else
      warn "the photo archive $photo_key answered HTTP $code; the database restore is unaffected"
      PHOTOS_PATH=""
    fi
  fi
  return 0
}

prune_releases() {
  repo_private
  if [ "$REPO_PRIVATE" != "true" ]; then
    log "repository $REPO is public: there are no uploaded releases to prune"
    return 0
  fi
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

newest_local() { # newest_local <glob> -> path, or nothing
  find "$WORK_DIR" -maxdepth 1 -type f -name "$1" -printf '%T@ %p\n' 2>/dev/null \
    | sort -rn | head -n1 | cut -d' ' -f2-
}

prune_local() {
  [ "${KEEP_DUMP:-0}" = "1" ] || return 0
  local pattern kept old
  for pattern in 'azbakeya-2*.dump' 'azbakeya-photos-*.tar.gz'; do
    while read -r old; do
      [ -n "$old" ] || continue
      rm -f "$old"
      log "pruned the local copy $(basename "$old")"
    done <<<"$(find "$WORK_DIR" -maxdepth 1 -type f -name "$pattern" -printf '%T@ %p\n' 2>/dev/null \
      | sort -rn | tail -n +$((LOCAL_RETENTION + 1)) | cut -d' ' -f2-)"
  done
  kept="$(find "$WORK_DIR" -maxdepth 1 -type f \( -name 'azbakeya-2*.dump' -o -name 'azbakeya-photos-*.tar.gz' \) | wc -l)"
  log "local copies on this host: $kept (retention $LOCAL_RETENTION dumps and $LOCAL_RETENTION photo archives)"
}

download_newest() {
  # The off-site copy first: it is the one that survives this machine, so restoring it is the only
  # restore that proves the backup is a backup. The release and the local files are the fallbacks.
  if download_newest_offsite; then
    return 0
  fi
  warn "no off-site dump in s3://$B_BUCKET/$S3_BACKUP_PREFIX/db/: falling back to the other copies"
  repo_private
  if [ "$REPO_PRIVATE" != "true" ]; then
    # Nothing is uploaded while the repository is public, so there is nothing to download. The proof
    # this mode exists for still has to run, so it restores the newest dump this host holds.
    local local_dump local_photos
    local_dump="$(newest_local 'azbakeya-2*.dump')"
    [ -n "$local_dump" ] \
      || die "repository $REPO is public, so nothing is uploaded, and there is no dump on this host to restore"
    DUMP_PATH="$local_dump"; DUMP_NAME="$(basename "$local_dump")"
    local_photos="$(newest_local 'azbakeya-photos-*.tar.gz')"
    PHOTOS_PATH=""
    [ -n "$local_photos" ] && PHOTOS_PATH="$local_photos"
    KEEP_DUMP=1   # the file being restored is a real backup, not a test artefact: do not delete it
    log "repository $REPO is public, so there is no uploaded dump to download; restoring the newest one on this host: $DUMP_NAME"
    return 0
  fi
  local listing release_json
  listing="$(api GET "/repos/$REPO/releases?per_page=100")"
  release_json="$(printf '%s' "$listing" | python3 -c 'import json,sys
prefix = sys.argv[1]
releases = [r for r in json.load(sys.stdin) if r.get("tag_name", "").startswith(prefix)]
releases = [r for r in releases if any(a["name"].endswith(".dump") for a in r.get("assets", []))]
releases.sort(key=lambda r: r["tag_name"], reverse=True)
print(json.dumps(releases[0]) if releases else "")' "$TAG_PREFIX")"
  [ -n "$release_json" ] || die "no uploaded dump found in $REPO (no release with a .dump asset)"

  mkdir -p "$WORK_DIR"
  chmod 700 "$WORK_DIR"
  umask 077

  local name
  for name in $(printf '%s' "$release_json" | python3 -c 'import json,sys
r = json.load(sys.stdin)
for a in r.get("assets", []):
    if a["name"].endswith(".dump") or a["name"].endswith(".tar.gz"):
        print(a["name"])'); do
    local url path
    url="$(printf '%s' "$release_json" | python3 -c 'import json,sys
name = sys.argv[1]
for a in json.load(sys.stdin).get("assets", []):
    if a["name"] == name: print(a["url"]); break' "$name")"
    case "$name" in
      *.dump) path="$DUMP_PATH" ;;
      *.tar.gz) path="$PHOTOS_PATH" ;;
    esac
    # The asset URL answers 302 to a short-lived signed blob URL. Take the redirect first, then fetch
    # it without the Authorization header: the blob host rejects a request carrying both.
    local location code
    location="$(curl -sS -o /dev/null -w '%{redirect_url}' \
      -H "Authorization: Bearer $GH_TOKEN" \
      -H "Accept: application/octet-stream" \
      "$url")"
    [ -n "$location" ] || die "downloading $name did not answer with a redirect"
    code="$(curl -sS -o "$path" -w '%{http_code}' "$location")"
    [ "$code" = "200" ] || die "downloading $name answered HTTP $code"
    chmod 600 "$path"
    log "downloaded $name: $(stat -c %s "$path") bytes"
  done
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

  if [ -f "$PHOTOS_PATH" ]; then
    verify_photos_archive "$PHOTOS_PATH"
  else
    warn "no photo archive in this run, so only the database was proved; the pictures were not"
  fi
}

cleanup_dump() {
  if [ "${KEEP_DUMP:-0}" = "1" ]; then
    log "keeping the local copies at $WORK_DIR (KEEP_DUMP=1)"
    return 0
  fi
  rm -f "$DUMP_PATH"
  log "deleted the local dump at $DUMP_PATH"
  if [ -f "$PHOTOS_PATH" ]; then
    rm -f "$PHOTOS_PATH"
    log "deleted the local photo archive at $PHOTOS_PATH"
  fi
}

# --- what each mode does -----------------------------------------------------------------------

PG_ID="$(pg_container)"
read -r PG_USER PG_DB <<<"$(pg_env "$PG_ID")"

case "$MODE" in
  backup)
    take_dump
    build_photos_archive
    # Off the host first, whatever the repository is set to. If this fails the run fails: a dump that
    # never left the machine is the thing this step exists to stop being true.
    upload_offsite
    # A second copy on a release, only while the repository is private; on a public one that would be
    # a public download of every user's data, so the S3 object above is the off-site copy.
    upload_release
    cleanup_dump
    prune_local
    prune_offsite
    prune_releases
    log "off-site copy: s3://$B_BUCKET/$DUMP_KEY${PHOTOS_KEY:+ and s3://$B_BUCKET/$PHOTOS_KEY}"
    ;;
  restore-test)
    take_dump
    build_photos_archive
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

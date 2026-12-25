#!/usr/bin/env bash
#
# The database check that runs on the server before a deploy, and the one that runs after it.
#
# A migration is the one part of a deploy that cannot be undone by putting the old images back:
# rollback.sh restores code, not schema. So the schema change is the thing worth proving before the
# code that needs it goes live, and the thing worth confirming after it does. This script does both,
# in one file, because the two halves share every helper and the second half compares against what
# the first one recorded.
#
#   MODE=preflight     (the default) what runs before the deploy
#   MODE=post-deploy   what runs after it
#
# What preflight does, in order, and it stops at the first failure:
#
#   1. pg_dump the live database, custom format, with the same command and the same sanity checks
#      deploy/backup-db.sh uses. A dump that is too small or does not list this site's tables is not
#      a backup, and the run stops rather than testing a migration against nothing.
#   2. create a scratch database on the same server, restore that dump into it, and prove the restore
#      happened: every table present, no table with fewer rows than the live database had.
#   3. run the migrations the new build carries against the scratch database, with the same runner
#      the API uses on boot - the api image itself, started with --migrate, which is the code path
#      compose.prod.yml triggers with Database__AutoMigrate. Not a re-implementation: if the image
#      applies them differently, this is the thing that notices.
#   4. compare the scratch database before and after those migrations, two ways:
#        rows     every table's row count, and a table that lost rows fails the run
#        columns  every table's columns, and a column or table that disappeared fails the run
#      Both are needed: dropping a column moves no row count, and deleting rows changes no column.
#      A deliberate deletion is not a silent pass - it has to be named in PREFLIGHT_ACCEPT_ROW_LOSS
#      (or PREFLIGHT_ACCEPT_SCHEMA_LOSS), and the summary still prints it.
#   5. print a summary: what was dumped, which migrations the image applied, which tables changed,
#      and whether the deploy is safe to go ahead. Exit 0 means safe, 1 means do not deploy.
#
# What post-deploy does: re-counts the live database, compares it against the counts preflight
# recorded, and reads /health for the commit that is actually serving. Same rule: a table that lost
# rows fails, a table that gained them is a user using the site and is printed, not a failure.
#
# Running it, by hand on the server:
#
#   cd /srv/azbakeya
#   API_IMAGE=ghcr.io/abdalrhman-mostafa/azbakeya-api:<sha> bash deploy/preflight.sh
#   # ... deploy ...
#   MODE=post-deploy DEPLOY_SHA=<sha> bash deploy/preflight.sh
#
# The same shape as the backup job, which .github/workflows/backup.yml sends over SSM (no SSH, no
# new port); the same command works from there. It is not wired into deploy-remote.sh yet, so today
# it is a step that a person - or a workflow added later - runs. It reads the database and the
# container's environment; it writes one scratch database, which a trap drops on every exit path,
# and one dump per run in a directory only its owner can read.
#
# What it will never do: touch the live database (it only reads it), run `docker compose down`, run
# `docker compose down -v`, prune a volume, or drop a database whose name this script did not make.
#
# Exit status: 0 the check passed; 1 it failed, with the reason printed.

set -euo pipefail

case "${1:-}" in
  -h|--help|help) sed -n '3,45p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
esac

: "${DEPLOY_PATH:?DEPLOY_PATH must be set}"

MODE="${MODE:-preflight}"
WORK_DIR="${PREFLIGHT_WORK_DIR:-$HOME/.azbakeya-preflight}"
DUMP_RETENTION="${DUMP_RETENTION:-10}"       # dumps kept on this host, newest first
MIN_BYTES="${MIN_BYTES:-32768}"              # an empty custom-format dump is a couple of kilobytes
SCRATCH_PREFIX="azbakeya_preflight_"
JOURNAL_TABLE="public.schemaversions"        # DbUp's own ledger; never part of a data comparison
REQUIRED_TABLES="${REQUIRED_TABLES:-auth.users catalog.listings}"
ACCEPT_ROW_LOSS="${PREFLIGHT_ACCEPT_ROW_LOSS:-}"
ACCEPT_SCHEMA_LOSS="${PREFLIGHT_ACCEPT_SCHEMA_LOSS:-}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1/health}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

cd "$DEPLOY_PATH"

COMPOSE=(docker compose -f compose.prod.yml)

log() { printf '%s  %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
warn() { printf '%s  WARNING: %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; }
die() { printf '%s  FAILED: %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; exit 1; }

usage() {
  sed -n '3,45p' "$0" | sed 's/^# \{0,1\}//'
}

# --- the container, and the database inside it ---------------------------------------------------
#
# The same two lookups deploy/backup-db.sh does, and for the same reason: the database and role come
# from the postgres container's own environment, so this script never holds a copy of them that can
# drift from compose.prod.yml. The password is read the same way and only ever travels in the
# environment of a child process, never on a command line where `ps` would show it.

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

# --- what the database looks like -----------------------------------------------------------------
#
# Row counts and columns are read from the catalogue rather than from a fixed list of tables, so a
# migration that adds a table is covered by both comparisons without this script being edited.

table_counts() { # table_counts <db> -> "schema.table|rows" per line, every base table
  local db="$1" query
  query="$(psql_in "$db" "select string_agg(format('select %L as t, count(*) as c from %I.%I', table_schema||'.'||table_name, table_schema, table_name), ' union all ' order by table_schema||'.'||table_name) from information_schema.tables where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog','information_schema')")"
  [ -n "$query" ] || die "could not list the tables of $db"
  psql_in "$db" "$query"
}

table_list() { # table_list <db> -> "schema.table" per line
  psql_in "$1" "select n.nspname||'.'||c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r','p') and n.nspname not in ('pg_catalog','information_schema')
    order by 1"
}

column_list() { # column_list <db> -> "schema.table|column|type" per line
  psql_in "$1" "select n.nspname||'.'||c.relname, a.attname, format_type(a.atttypid, a.atttypmod)
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r','p') and a.attnum > 0 and not a.attisdropped
      and n.nspname not in ('pg_catalog','information_schema')
    order by 1, 2"
}

journal_scripts() { # journal_scripts <db> -> one applied migration per line, oldest first
  local db="$1" present
  present="$(psql_in "$db" "select to_regclass('$JOURNAL_TABLE') is not null")"
  [ "$present" = "t" ] || return 0
  # DbUp's ledger: schemaversionsid, scriptname, applied. Ordered by the id, which is the order the
  # scripts were applied in, so the difference between two reads is the migrations this run added.
  psql_in "$db" "select scriptname from $JOURNAL_TABLE order by schemaversionsid"
}

# --- the dump ---------------------------------------------------------------------------------------

take_dump() { # take_dump <path>
  local path="$1" bytes tables listing
  log "dumping $PG_DB from container $PG_ID"
  "${COMPOSE[@]}" exec -T postgres pg_dump -U "$PG_USER" -d "$PG_DB" -Fc -Z6 >"$path" \
    || die "pg_dump exited non-zero"

  bytes="$(stat -c %s "$path")"
  [ "$bytes" -ge "$MIN_BYTES" ] \
    || die "the dump is $bytes bytes, under the $MIN_BYTES-byte floor; refusing to test a migration against it"

  # The same proof deploy/backup-db.sh demands before it calls a file a backup: a readable archive
  # that lists this site's tables. Size alone would pass a dump of an empty database.
  listing="$("${COMPOSE[@]}" exec -T postgres pg_restore -l <"$path")" \
    || die "the dump is not a readable archive"
  tables="$(printf '%s' "$listing" | grep -c 'TABLE DATA' || true)"
  [ "${tables:-0}" -ge 10 ] \
    || die "the archive lists $tables table-data entries; that is not this database, refusing"
  local required
  for required in $REQUIRED_TABLES; do
    printf '%s' "$listing" | grep -q "TABLE DATA $required " \
      || die "the archive has no data for '$required'; refusing to test a migration against it"
  done

  chmod 600 "$path"
  log "dump ready: $(basename "$path") ($bytes bytes, $tables tables with data)"
}

prune_dumps() { # keeps the newest $DUMP_RETENTION dumps, deletes the rest
  local old count
  while read -r old; do
    [ -n "$old" ] || continue
    rm -f "$old"
    log "pruned the local dump $(basename "$old")"
  done <<<"$(find "$WORK_DIR" -maxdepth 1 -type f -name 'azbakeya-preflight-*.dump' -printf '%T@ %p\n' 2>/dev/null \
    | sort -rn | tail -n +$((DUMP_RETENTION + 1)) | cut -d' ' -f2-)"
  count="$(find "$WORK_DIR" -maxdepth 1 -type f -name 'azbakeya-preflight-*.dump' | wc -l)"
  log "local dumps on this host: $count (retention $DUMP_RETENTION)"
}

# --- the scratch database ---------------------------------------------------------------------------
#
# A restore doubles the size of the database for as long as it exists, on a small VPS with one disk.
# A run that dies halfway and leaves the copy behind is therefore a disk that fills up quietly and a
# Postgres that stops answering, which is a worse outage than the one this script exists to prevent.
# So the drop is a trap on every exit path, not a line at the end.

SCRATCH_DB=""
SCRATCH_CREATED=0

cleanup() {
  local status=$?
  trap - EXIT INT TERM
  if [ "$SCRATCH_CREATED" = "1" ]; then
    if psql_in postgres "drop database if exists \"$SCRATCH_DB\"" >/dev/null 2>&1; then
      log "dropped the scratch database $SCRATCH_DB"
    else
      warn "could not drop the scratch database $SCRATCH_DB; drop it by hand before the next run:"
      warn "  docker compose -f compose.prod.yml exec -T postgres psql -U $PG_USER -d postgres -c 'drop database if exists \"$SCRATCH_DB\"'"
    fi
  fi
  exit "$status"
}

make_scratch() {
  SCRATCH_DB="${SCRATCH_PREFIX}${STAMP}_$$"
  case "$SCRATCH_DB" in
    "${SCRATCH_PREFIX}"*) ;;
    *) die "refusing to work with a scratch database named '$SCRATCH_DB'" ;;
  esac
  [ "$SCRATCH_DB" != "$PG_DB" ] || die "the scratch database name collides with the live database"

  # Leftovers from a run that was killed before its trap could fire. They are listed, not dropped:
  # a database with this prefix could belong to a run happening right now.
  local stale
  stale="$(psql_in postgres "select datname from pg_database where datname like '${SCRATCH_PREFIX}%' and datname <> '$SCRATCH_DB' order by 1")"
  if [ -n "$stale" ]; then
    warn "scratch databases from an earlier run are still on this server, holding disk:"
    printf '  %s\n' $stale >&2
    warn "drop the ones nobody is using: psql -U $PG_USER -d postgres -c 'drop database <name>'"
  fi

  log "creating the scratch database $SCRATCH_DB"
  psql_in postgres "create database \"$SCRATCH_DB\"" >/dev/null
  SCRATCH_CREATED=1
}

restore_into_scratch() { # restore_into_scratch <dump> <live-counts-before>
  local dump="$1" before="$2" log_file="$WORK_DIR/restore-$STAMP.log" after restored missing=0 fewer=0
  log "restoring $(basename "$dump") into $SCRATCH_DB"
  if ! "${COMPOSE[@]}" exec -T postgres pg_restore -U "$PG_USER" -d "$SCRATCH_DB" --no-owner <"$dump" >"$log_file" 2>&1; then
    # pg_restore exits non-zero on warnings too; what matters is whether it printed errors.
    if grep -qE 'error:|FATAL' "$log_file"; then
      grep -E 'error:|FATAL' "$log_file" | head -n 20 >&2
      die "pg_restore reported errors (see above)"
    fi
    log "pg_restore exited non-zero with warnings only; continuing"
  fi

  table_counts "$SCRATCH_DB" >"$WORK_DIR/restored-$STAMP.txt"
  table_counts "$PG_DB" >"$WORK_DIR/live-after-dump-$STAMP.txt"

  # The restore is proved the way the backup job proves one: every table present, none with fewer
  # rows than the live database had when the dump was taken. Rows added while the dump ran make the
  # live count higher, which is a user using the site, not a broken restore.
  while IFS='|' read -r table rows; do
    restored="$(awk -F'|' -v t="$table" '$1 == t {print $2}' "$WORK_DIR/restored-$STAMP.txt")"
    after="$(awk -F'|' -v t="$table" '$1 == t {print $2}' "$WORK_DIR/live-after-dump-$STAMP.txt")"
    if [ -z "$restored" ]; then
      printf '  %-44s %8s | %8s  MISSING FROM THE RESTORE\n' "$table" "$rows" "-"
      missing=$((missing + 1))
    elif [ "$restored" -lt "$rows" ]; then
      printf '  %-44s %8s | %8s | %8s  FEWER ROWS THAN LIVE\n' "$table" "$rows" "$restored" "$after"
      fewer=$((fewer + 1))
    fi
  done <"$before"

  [ "$missing" -eq 0 ] || die "$missing table(s) are missing from the restore; the dump is not restorable"
  [ "$fewer" -eq 0 ] || die "$fewer table(s) came back with fewer rows than the live database had"
  log "restore proved: every table present, none with fewer rows than live"
  rm -f "$log_file"
}

# --- the migrations, run the way the API runs them ---------------------------------------------------
#
# The api image is the only thing on this host that carries both the migration scripts and the runner
# that applies them, and `--migrate` is the same entry point compose.prod.yml reaches through
# Database__AutoMigrate=true. Running it here against the scratch database is therefore the closest
# thing to the boot that has not happened yet. Its connection string points at the scratch database,
# which is a copy: the live database is not a parameter of this step.

run_migrations() { # run_migrations <log file>
  local log_file="$1"
  [ -n "${API_IMAGE:-}" ] || die "API_IMAGE must be set to the api image of the build being deployed"
  if ! docker image inspect "$API_IMAGE" >/dev/null 2>&1; then
    log "$API_IMAGE is not on this host yet; pulling it (this does not change what is running)"
    docker pull "$API_IMAGE" >/dev/null || die "could not pull $API_IMAGE"
  fi

  # The password reaches the container through this process's environment, never through argv.
  export ConnectionStrings__Postgres="Host=postgres;Port=5432;Database=$SCRATCH_DB;Username=$PG_USER;Password=$PG_PASSWORD;Timeout=15;Command Timeout=300"
  export API_IMAGE

  log "applying the migrations in $API_IMAGE to $SCRATCH_DB"
  if ! "${COMPOSE[@]}" run --rm --no-deps -e ConnectionStrings__Postgres api --migrate >"$log_file" 2>&1; then
    printf '%s\n' "--- the last 40 lines of the migration run ---" >&2
    tail -n 40 "$log_file" >&2 || true
    die "the migrations failed against the scratch database; the deploy must not proceed"
  fi
  log "the migrations applied cleanly"
}

image_scripts() { # the migration scripts the image carries, when it can be asked cheaply
  docker run --rm --entrypoint ls "$API_IMAGE" /app/database/migrations 2>/dev/null \
    | grep -E '^[0-9]{3}_.*\.sql$' || true
}

# --- what changed ------------------------------------------------------------------------------------
#
# Both comparisons answer the same question - did this migration take anything away - and both are
# written to be quiet when the answer is no. Growth is not an event: somebody signs up while the
# dump is being taken and a count goes up, which is the site working. Only a loss stops the run, and
# only when a person has not named that table in PREFLIGHT_ACCEPT_ROW_LOSS / ..._SCHEMA_LOSS.

accepted() { # accepted <list> <name>
  case ",$1," in
    *",$2,"*) return 0 ;;
    *) return 1 ;;
  esac
}

ROW_FAILURES=0
COLUMN_FAILURES=0
ROW_ACCEPTED=0
COLUMN_ACCEPTED=0

compare_rows() { # compare_rows <before> <after>
  local before="$1" after="$2" kind table rows_before rows_after delta
  [ -s "$before" ] || die "there are no row counts in $before; nothing to compare against"
  [ -s "$after" ] || die "there are no row counts in $after; the database did not answer"
  while IFS='|' read -r kind table rows_before rows_after; do
    case "$kind" in
      GONE)
        if accepted "$ACCEPT_ROW_LOSS" "$table"; then
          printf '  %-44s %8s | %8s  TABLE DROPPED, ACCEPTED\n' "$table" "$rows_before" "-"
          ROW_ACCEPTED=$((ROW_ACCEPTED + 1))
        else
          printf '  %-44s %8s | %8s  TABLE DROPPED\n' "$table" "$rows_before" "-"
          ROW_FAILURES=$((ROW_FAILURES + 1))
        fi
        ;;
      NEW)
        printf '  %-44s %8s | %8s  new table\n' "$table" "-" "$rows_after"
        ;;
      *)
        delta=$((rows_after - rows_before))
        if [ "$delta" -lt 0 ]; then
          if accepted "$ACCEPT_ROW_LOSS" "$table"; then
            printf '  %-44s %8s | %8s  %+d  LOST ROWS, ACCEPTED\n' "$table" "$rows_before" "$rows_after" "$delta"
            ROW_ACCEPTED=$((ROW_ACCEPTED + 1))
          else
            printf '  %-44s %8s | %8s  %+d  LOST ROWS\n' "$table" "$rows_before" "$rows_after" "$delta"
            ROW_FAILURES=$((ROW_FAILURES + 1))
          fi
        else
          printf '  %-44s %8s | %8s  %+d  grew\n' "$table" "$rows_before" "$rows_after" "$delta"
        fi
        ;;
    esac
  done < <(awk -F'|' -v journal="$JOURNAL_TABLE" '
    NR == FNR { before[$1] = $2; next }
    { after[$1] = $2 }
    END {
      for (t in before) {
        if (t == journal) continue
        if (!(t in after)) printf "GONE|%s|%s|-\n", t, before[t]
        else if (before[t] != after[t]) printf "CHANGED|%s|%s|%s\n", t, before[t], after[t]
        seen[t] = 1
      }
      for (t in after) {
        if (t == journal || (t in seen) || (t in before)) continue
        printf "NEW|%s|-|%s\n", t, after[t]
      }
    }' "$before" "$after" | sort -t'|' -k2,2)
}

compare_columns() { # compare_columns <before> <after>
  local before="$1" after="$2" kind table column type_before type_after
  [ -s "$before" ] || die "there are no columns in $before; nothing to compare against"
  [ -s "$after" ] || die "there are no columns in $after; the database did not answer"
  while IFS='|' read -r kind table column type_before type_after; do
    case "$kind" in
      TABLE)
        if accepted "$ACCEPT_SCHEMA_LOSS" "$table"; then
          printf '  %-44s TABLE DROPPED, ACCEPTED\n' "$table"
          COLUMN_ACCEPTED=$((COLUMN_ACCEPTED + 1))
        else
          printf '  %-44s TABLE DROPPED\n' "$table"
          COLUMN_FAILURES=$((COLUMN_FAILURES + 1))
        fi
        ;;
      GONE)
        if [ -n "${DROPPED[$table]:-}" ]; then
          continue   # the whole table is gone; compare_tables reports it once
        fi
        if accepted "$ACCEPT_SCHEMA_LOSS" "$table.$column"; then
          printf '  %-44s %-28s COLUMN DROPPED, ACCEPTED\n' "$table" "$column"
          COLUMN_ACCEPTED=$((COLUMN_ACCEPTED + 1))
        else
          printf '  %-44s %-28s COLUMN DROPPED (%s)\n' "$table" "$column" "$type_before"
          COLUMN_FAILURES=$((COLUMN_FAILURES + 1))
        fi
        ;;
      RETYPED)
        printf '  %-44s %-28s TYPE %s -> %s\n' "$table" "$column" "$type_before" "$type_after"
        ;;
      ADDED)
        printf '  %-44s %-28s new column (%s)\n' "$table" "$column" "$type_after"
        ;;
    esac
  done < <(awk -F'|' '
    # awk reads one file at a time, so the "after" side is read first into an array and the "before"
    # side is streamed against it: what is in before and not in after was taken away.
    NR == FNR { after[$1 "|" $2] = $3; next }
    { key = $1 "|" $2
      if (!(key in after)) printf "GONE|%s|%s|%s|-\n", $1, $2, $3
      else { if (after[key] != $3) printf "RETYPED|%s|%s|%s|%s\n", $1, $2, $3, after[key]; delete after[key] } }
    END { for (k in after) { split(k, p, "|"); printf "ADDED|%s|%s|-|%s\n", p[1], p[2], after[k] } }' \
    "$after" "$before" | sort -t'|' -k2,2 -k3,3)
}

declare -A DROPPED=()

compare_tables() { # compare_tables <before-list> <after-list>
  local before="$1" after="$2" table
  while read -r table; do
    [ -n "$table" ] || continue
    DROPPED[$table]=1
    if accepted "$ACCEPT_SCHEMA_LOSS" "$table"; then
      printf '  %-44s TABLE DROPPED, ACCEPTED\n' "$table"
      COLUMN_ACCEPTED=$((COLUMN_ACCEPTED + 1))
    else
      printf '  %-44s TABLE DROPPED\n' "$table"
      COLUMN_FAILURES=$((COLUMN_FAILURES + 1))
    fi
  done < <(comm -23 <(sort -u "$before") <(sort -u "$after"))
}

# --- preflight ---------------------------------------------------------------------------------------

preflight() {
  local dump="$WORK_DIR/azbakeya-preflight-$STAMP.dump"
  local before_rows="$WORK_DIR/scratch-before-$STAMP.txt"
  local after_rows="$WORK_DIR/scratch-after-$STAMP.txt"
  local before_cols="$WORK_DIR/scratch-before-columns-$STAMP.txt"
  local after_cols="$WORK_DIR/scratch-after-columns-$STAMP.txt"
  local before_tables="$WORK_DIR/scratch-before-tables-$STAMP.txt"
  local after_tables="$WORK_DIR/scratch-after-tables-$STAMP.txt"
  local journal_before="$WORK_DIR/journal-before-$STAMP.txt"
  local journal_after="$WORK_DIR/journal-after-$STAMP.txt"

  umask 077
  mkdir -p "$WORK_DIR"
  chmod 700 "$WORK_DIR"

  [ -f .env ] || die "there is no .env in $DEPLOY_PATH, so this is not the deployment this script is for"

  # Disk first, before anything is written. A dump plus a restored copy of it is roughly twice the
  # size of the database, and the one outcome worse than a failed preflight is a full disk on the
  # host that is serving the site.
  local db_bytes free
  db_bytes="$(psql_in "$PG_DB" "select pg_database_size(current_database())")"
  free="$(df --output=avail -B1 "$WORK_DIR" | tail -n1 | tr -d ' ')"
  if [ "$free" -lt $((db_bytes * 2 + 52428800)) ]; then
    die "there is not enough room for this check: the database is $db_bytes bytes, the dump and its copy need about $((db_bytes * 2)), and $WORK_DIR has $free bytes free"
  fi
  log "database $db_bytes bytes, $free bytes free in $WORK_DIR"

  # The scratch database is created by the role the API connects as, so that role has to be allowed
  # to create one. Saying so here is better than failing on a permission error four steps in.
  local can_create
  can_create="$(psql_in postgres "select rolcreatedb or rolsuper from pg_roles where rolname = '$PG_USER'")"
  [ "$can_create" = "t" ] \
    || die "the role $PG_USER cannot create a database, and this check needs a scratch one. Grant it CREATEDB, or run this as a role that has it"

  # 1. the dump
  take_dump "$dump"
  table_counts "$PG_DB" >"$WORK_DIR/live-before-$STAMP.txt"

  # 2. the restore
  make_scratch
  restore_into_scratch "$dump" "$WORK_DIR/live-before-$STAMP.txt"

  # 3. the migrations
  table_counts "$SCRATCH_DB" >"$before_rows"
  column_list "$SCRATCH_DB" >"$before_cols"
  table_list "$SCRATCH_DB" >"$before_tables"
  journal_scripts "$SCRATCH_DB" >"$journal_before"
  run_migrations "$WORK_DIR/migrate-$STAMP.log"
  table_counts "$SCRATCH_DB" >"$after_rows"
  column_list "$SCRATCH_DB" >"$after_cols"
  table_list "$SCRATCH_DB" >"$after_tables"
  journal_scripts "$SCRATCH_DB" >"$journal_after"

  # 4. what changed
  log "rows, per table, before and after the migrations (only tables that changed are listed)"
  compare_rows "$before_rows" "$after_rows"
  log "columns, per table, before and after the migrations (only tables that changed are listed)"
  compare_tables "$before_tables" "$after_tables"
  compare_columns "$before_cols" "$after_cols"

  # 5. the summary, and the record post-deploy compares against
  local applied applied_count=0
  applied="$(comm -13 <(sort "$journal_before") <(sort "$journal_after") | sort)"
  if [ -n "$applied" ]; then
    applied_count="$(printf '%s\n' "$applied" | grep -c . || true)"
  fi
  local scripts_in_image
  scripts_in_image="$(image_scripts | wc -l | tr -d ' ')"

  printf '\n'
  printf '%s\n' "---------------- preflight summary ----------------"
  printf '  database dumped      %s (%s bytes, %s tables)\n' \
    "$(basename "$dump")" "$(stat -c %s "$dump")" "$(wc -l <"$before_rows" | tr -d ' ')"
  printf '  restore proved       %s\n' "$SCRATCH_DB"
  printf '  api image            %s\n' "${API_IMAGE:-(not set)}"
  if [ "$scripts_in_image" != "0" ]; then
    printf '  scripts in the image %s\n' "$scripts_in_image"
  fi
  printf '  migrations applied   %s\n' "$applied_count"
  if [ "$applied_count" != "0" ]; then
    printf '%s\n' "$applied" | sed 's/^/                         /'
  fi
  printf '  rows lost            %s table(s) (%s accepted)\n' "$ROW_FAILURES" "$ROW_ACCEPTED"
  printf '  schema removed       %s item(s) (%s accepted)\n' "$COLUMN_FAILURES" "$COLUMN_ACCEPTED"
  if [ "$ROW_FAILURES" -eq 0 ] && [ "$COLUMN_FAILURES" -eq 0 ]; then
    printf '  verdict              SAFE TO DEPLOY\n'
  else
    printf '  verdict              DO NOT DEPLOY\n'
  fi
  printf '%s\n' "---------------------------------------------------"

  # What post-deploy compares the live database against. Written whatever the verdict, because a run
  # that failed still says what the live database looked like when somebody looked.
  table_counts "$PG_DB" >"$WORK_DIR/counts-${DEPLOY_SHA:-unknown}-$STAMP.txt"
  printf '  baseline for post-deploy: %s\n' "$WORK_DIR/counts-${DEPLOY_SHA:-unknown}-$STAMP.txt"

  prune_dumps

  [ "$ROW_FAILURES" -eq 0 ] || die "$ROW_FAILURES table(s) lost rows to these migrations. If the deletion is intended, name the table(s) in PREFLIGHT_ACCEPT_ROW_LOSS and run this again; otherwise fix the migration."
  [ "$COLUMN_FAILURES" -eq 0 ] || die "$COLUMN_FAILURES column(s) or table(s) disappeared. Migrations here are additive: drop a column in two steps, or name it in PREFLIGHT_ACCEPT_SCHEMA_LOSS if the removal is intended."
  log "preflight passed: this deploy does not take data away"
}

# --- post-deploy -------------------------------------------------------------------------------------
#
# The other half of the same question, asked after the code is serving: does the live database still
# have everything it had before the deploy, and is the commit answering /health the one that was
# deployed. It reads counts, never writes. A table that gained rows is the site being used between
# the two runs, which is the expected shape of a healthy deploy and is printed as growth.

post_deploy() {
  local baseline="${BASELINE:-}" after="$WORK_DIR/live-post-deploy-$STAMP.txt"
  local candidate

  [ -n "${DEPLOY_SHA:-}" ] || die "DEPLOY_SHA must be set to the commit that was deployed"

  if [ -z "$baseline" ]; then
    candidate="$(find "$WORK_DIR" -maxdepth 1 -type f -name "counts-$DEPLOY_SHA-*.txt" -printf '%T@ %p\n' 2>/dev/null \
      | sort -rn | head -n1 | cut -d' ' -f2-)"
    if [ -z "$candidate" ]; then
      warn "there is no preflight baseline for $DEPLOY_SHA; using the newest one on this host"
      candidate="$(find "$WORK_DIR" -maxdepth 1 -type f -name 'counts-*.txt' -printf '%T@ %p\n' 2>/dev/null \
        | sort -rn | head -n1 | cut -d' ' -f2-)"
    fi
    baseline="$candidate"
  fi
  [ -n "$baseline" ] && [ -f "$baseline" ] \
    || die "no preflight baseline in $WORK_DIR: run MODE=preflight before the deploy, or pass BASELINE=<file>"
  log "comparing the live database against $baseline"

  table_counts "$PG_DB" >"$after"
  log "rows, per table, since the preflight dump (only tables that changed are listed)"
  compare_rows "$baseline" "$after"

  # /health through the loopback, which is the same path a visitor's request takes: Caddy, then the
  # API. The commit in the answer is Build__Commit, set from DEPLOY_SHA by compose.prod.yml.
  local answer commit
  answer="$(curl -fsS --max-time 10 "$HEALTH_URL" 2>/dev/null || true)"
  [ -n "$answer" ] || die "$HEALTH_URL did not answer; the site is not serving"
  commit="$(printf '%s' "$answer" | python3 -c 'import json,sys
try:
    print(json.load(sys.stdin).get("commit", ""))
except Exception:
    print("")' 2>/dev/null || true)"
  [ -n "$commit" ] || die "$HEALTH_URL answered without a commit: $answer"

  local matches=0
  case "$commit" in
    "$DEPLOY_SHA"*) matches=1 ;;
    *) case "$DEPLOY_SHA" in "$commit"*) matches=1 ;; esac ;;
  esac

  printf '\n'
  printf '%s\n' "--------------- post-deploy summary ---------------"
  printf '  live database        %s\n' "$PG_DB"
  printf '  baseline             %s\n' "$baseline"
  printf '  rows lost            %s table(s) (%s accepted)\n' "$ROW_FAILURES" "$ROW_ACCEPTED"
  printf '  /health commit       %s\n' "$commit"
  printf '  deployed commit      %s\n' "$DEPLOY_SHA"
  if [ "$matches" -eq 1 ] && [ "$ROW_FAILURES" -eq 0 ]; then
    printf '  verdict              DEPLOY CONFIRMED\n'
  else
    printf '  verdict              CHECK THIS DEPLOY\n'
  fi
  printf '%s\n' "---------------------------------------------------"

  [ "$matches" -eq 1 ] || die "/health reports $commit, not $DEPLOY_SHA: the commit that was deployed is not the one serving"
  [ "$ROW_FAILURES" -eq 0 ] || die "$ROW_FAILURES table(s) lost rows during this deploy. Name them in PREFLIGHT_ACCEPT_ROW_LOSS only if the deletion was intended, and look at what the migration did."
  log "post-deploy check passed: $DEPLOY_SHA is serving and no table lost rows"
}

# --- what runs ----------------------------------------------------------------------------------------

case "$MODE" in
  preflight|post-deploy) ;;
  *) die "unknown MODE '$MODE' (preflight or post-deploy); --help prints what this does" ;;
esac

for tool in docker curl python3; do
  command -v "$tool" >/dev/null 2>&1 || die "$tool is missing on this host; the check cannot run"
done

PG_ID="$(pg_container)"
PG_USER="$(docker exec "$PG_ID" printenv POSTGRES_USER 2>/dev/null || true)"; [ -n "$PG_USER" ] || PG_USER="postgres"
PG_DB="$(docker exec "$PG_ID" printenv POSTGRES_DB 2>/dev/null || true)"
[ -n "$PG_DB" ] || die "the postgres container has no POSTGRES_DB; cannot tell which database is live"
PG_PASSWORD="$(docker exec "$PG_ID" printenv POSTGRES_PASSWORD 2>/dev/null || true)"

trap cleanup EXIT INT TERM

log "mode $MODE against $PG_DB in container $PG_ID"

case "$MODE" in
  preflight) preflight ;;
  post-deploy) post_deploy ;;
esac

log "done"

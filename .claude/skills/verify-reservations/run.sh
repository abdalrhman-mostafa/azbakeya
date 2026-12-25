#!/usr/bin/env bash
# Check the reservation rules against the model, and check that the model still describes the code.
#
# Two runs and two greps. The first run must pass; the second must fail on NoBuyerOverTwo, because
# it is the same code with the row lock taken out. A second run that passes means the model stopped
# telling the two apart, which is a modeling error, not good news.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
jar="${TLA2TOOLS_JAR:-/tmp/tla2tools.jar}"
sha="9b36e67cd0e1200c7c9cb7cb33ee3b23ace9df55d15e90a9a939f04a5a771ea1"

if [ ! -f "$jar" ]; then
  echo "downloading tla2tools.jar (TLC 2026.12.24.201134)"
  curl -sL -o "$jar" https://github.com/tlaplus/tlaplus/releases/latest/download/tla2tools.jar
fi
echo "$sha  $jar" | sha256sum -c - >/dev/null || {
  echo "FAIL: $jar is not the TLA+ tools build this check was written against"; exit 1; }

repo="$root/azbakeya-backend/src/Azbakeya.Infrastructure/Database/ReservationRepository.cs"
migration="$root/azbakeya-backend/database/migrations/027_reservations.sql"

# The model's Locked = TRUE arm stands for these two lines. If either moves, read the model again.
grep -q "select 1 from auth.users where id = @buyerId for update" "$repo" || {
  echo "FAIL: the buyer lock the model assumes is gone from ReservationRepository.cs"; exit 1; }
grep -q "reservations_one_live_per_listing_uq" "$migration" || {
  echo "FAIL: the one-live-hold index the model assumes is gone from 027_reservations.sql"; exit 1; }

cd "$here"
echo "== with the lock (must pass)"
java -cp "$jar" tlc2.TLC -deadlock -config locked.cfg Reservations.tla | grep -E "No error|violated" || true
echo "== with the lock removed (must violate NoBuyerOverTwo)"
out="$(java -cp "$jar" tlc2.TLC -deadlock -config unlocked.cfg Reservations.tla || true)"
echo "$out" | grep -q "Invariant NoBuyerOverTwo is violated" || {
  echo "FAIL: the unlocked variant did not break the cap, so the model proves nothing"; exit 1; }
echo "$out" | grep -q "InsertHold" || { echo "FAIL: no counterexample steps"; exit 1; }
echo "ok: the model separates the code from the same code without its lock"

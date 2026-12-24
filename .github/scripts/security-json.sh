#!/usr/bin/env bash
# The same findings as the markdown, as a file the Friday pass can read.
#
# The weekly audit should start with a week of evidence rather than from scratch, so this writes one
# small JSON per run: the verdict, the counts, and every check with its outcome and what it saw.
set -uo pipefail

FINDINGS="${FINDINGS:-/tmp/findings.tsv}"
OUT="${OUT:-/tmp/security-daily.json}"

count() { grep -c "^$1" "$FINDINGS" 2>/dev/null || true; }
critical=$(count CRITICAL); warn=$(count WARN); ok=$(count OK); total=$(wc -l < "$FINDINGS" 2>/dev/null | tr -d ' ')
: "${critical:=0}" "${warn:=0}" "${ok:=0}" "${total:=0}"

if [ "$total" -eq 0 ]; then verdict="nothing-ran"
elif [ "$critical" -gt 0 ]; then verdict="critical"
elif [ "$warn" -gt 0 ]; then verdict="warnings"
else verdict="clean"; fi

jq -n \
  --arg date "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" \
  --arg commit "${GITHUB_SHA:-unknown}" \
  --arg base "${BASE:-https://azbakeya.com}" \
  --arg verdict "$verdict" \
  --argjson critical "$critical" --argjson warn "$warn" --argjson ok "$ok" --argjson total "$total" \
  --rawfile findings "$FINDINGS" \
  '{
     date: $date, commit: $commit, site: $base, verdict: $verdict,
     counts: { critical: $critical, warnings: $warn, passed: $ok, total: $total },
     checks: ($findings | split("\n") | map(select(length > 0))
              | map(split("\t") | { severity: .[0], check: .[1], detail: .[2] }))
   }' > "$OUT"

cat "$OUT"

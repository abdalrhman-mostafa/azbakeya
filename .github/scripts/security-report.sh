#!/usr/bin/env bash
# The morning report: one markdown page, worst thing first, and a verdict in the first line.
#
# Reads the TSV the checks wrote and always exits 0. The red comes from the workflow's own
# "Fail when anything is critical" step, which reads the same TSV: a report step that fails after
# writing a good report reads as a broken report, and that is the one thing the morning cannot afford.
set -uo pipefail

FINDINGS="${FINDINGS:-/tmp/findings.tsv}"
critical=$(grep -c '^CRITICAL' "$FINDINGS" 2>/dev/null || true)
warn=$(grep -c '^WARN' "$FINDINGS" 2>/dev/null || true)
ok=$(grep -c '^OK' "$FINDINGS" 2>/dev/null || true)
total=$(wc -l < "$FINDINGS" 2>/dev/null | tr -d ' ')
: "${critical:=0}" "${warn:=0}" "${ok:=0}" "${total:=0}"

{
  echo "# Security, $(date -u '+%Y-%m-%d %H:%M UTC')"
  echo
  if [ "$total" -eq 0 ]; then
    echo "**VERDICT: NOTHING RAN.** No check produced a result. Treat this as a failure, not a pass."
  elif [ "$critical" -gt 0 ]; then
    echo "**VERDICT: CRITICAL - $critical critical, $warn warnings.** Act on this before anything else today."
  elif [ "$warn" -gt 0 ]; then
    echo "**VERDICT: no critical findings; $warn warnings to look at.** $ok checks passed."
  else
    echo "**VERDICT: clean.** All $ok checks passed, nothing to look at."
  fi
  echo

  if [ "$critical" -gt 0 ]; then
    echo "## Critical"
    echo
    grep '^CRITICAL' "$FINDINGS" | cut -f2- | awk -F'\t' '{ printf "- **%s** - %s\n", $1, $2 }'
    echo
  fi
  if [ "$warn" -gt 0 ]; then
    echo "## Warnings"
    echo
    grep '^WARN' "$FINDINGS" | awk -F'\t' '{ printf "- %s - %s\n", $2, $3 }'
    echo
  fi
  echo "## What passed"
  echo
  grep '^OK' "$FINDINGS" | awk -F'\t' '{ printf "- %s - %s\n", $2, $3 }'
} | tee /tmp/security-report.md

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  cat /tmp/security-report.md >> "$GITHUB_STEP_SUMMARY"
fi

# Written, and said out loud. Whether the run is red is the next step's decision, not this one's.
exit 0

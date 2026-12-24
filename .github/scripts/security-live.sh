#!/usr/bin/env bash
# The live checks: what the domain answers, what the console refuses, and what the certificate says.
#
# Read-only by design. It sends a handful of requests, none of them with a body that could write,
# and it never retries in a loop: a check that cannot run says so instead of hammering the site.
#
# Every finding is written to $FINDINGS as "severity<TAB>check<TAB>detail" so the report can put the
# worst thing first and say which check produced it.
set -uo pipefail

BASE="${BASE:-https://azbakeya.com}"
FINDINGS="${FINDINGS:-/tmp/findings.tsv}"
: > "$FINDINGS"

record() { printf '%s\t%s\t%s\n' "$1" "$2" "$3" >> "$FINDINGS"; }

# ---------------------------------------------------------------- 1. protected surfaces
# A page that answers 200 to an anonymous request is a page anyone can read. A redirect to the
# sign-in page is a refusal too, but it is worth naming as one so nobody reads it as a pass.
check_page() {
  local path="$1" code loc
  code=$(curl -sS -o /dev/null -m 15 -w '%{http_code}' "$BASE$path" 2>/dev/null) || code="000"
  loc=$(curl -sS -o /dev/null -m 15 -D - "$BASE$path" 2>/dev/null | grep -i '^location:' | tr -d '\r' | head -1)
  case "$code" in
    200) record CRITICAL "page $path" "answered 200 to an anonymous request - it is open" ;;
    401|403) record OK "page $path" "refused with $code" ;;
    30*) case "$loc" in
           *login*|*/admin*) record OK "page $path" "refused by redirect ($code to ${loc#* })" ;;
           *) record WARN "page $path" "redirected to something other than sign-in: $code ${loc:-no location}" ;;
         esac ;;
    5*) record CRITICAL "page $path" "answered $code - the refusal itself is broken" ;;
    *) record WARN "page $path" "answered $code, which is neither a refusal nor an open door" ;;
  esac
}

# The API answers in status codes, not pages: anything but 401/403 here is a finding.
check_api() {
  local method="$1" path="$2" body="${3:-}" code
  if [ -n "$body" ]; then
    code=$(curl -sS -o /dev/null -m 15 -X "$method" -H 'Content-Type: application/json' \
      --data "$body" -w '%{http_code}' "$BASE$path" 2>/dev/null) || code="000"
  else
    code=$(curl -sS -o /dev/null -m 15 -X "$method" -w '%{http_code}' "$BASE$path" 2>/dev/null) || code="000"
  fi
  case "$code" in
    401|403) record OK "$method $path" "refused with $code" ;;
    200) record CRITICAL "$method $path" "answered 200 without a session - the console is open" ;;
    5*) record CRITICAL "$method $path" "answered $code without a session" ;;
    *) record WARN "$method $path" "answered $code, expected 401 or 403" ;;
  esac
}

check_page "/admin"
check_page "/ar/admin"

DUMMY="00000000-0000-0000-0000-000000000000"
check_api GET  "/api/moderation/admin/reports"
check_api GET  "/api/moderation/admin/users"
check_api GET  "/api/moderation/admin/users/$DUMMY"
check_api GET  "/api/moderation/admin/stats"
check_api GET  "/api/moderation/admin/plans"
check_api GET  "/api/moderation/admin/users/$DUMMY/plan"
check_api GET  "/api/moderation/admin/plan-requests"
check_api POST "/api/moderation/reports" '{"listingId":"'"$DUMMY"'","reason":"SPAM"}'
check_api POST "/api/moderation/admin/users/$DUMMY/role" '{"role":"ADMIN","reason":"security check"}'
check_api POST "/api/moderation/admin/users/$DUMMY/suspend" '{"reason":"security check"}'
check_api POST "/api/moderation/admin/users/$DUMMY/plan" '{"planCode":"FIFTY","days":30,"reason":"security check"}'
check_api POST "/api/moderation/admin/listings/$DUMMY/hide" '{"reason":"security check"}'
check_api DELETE "/api/moderation/admin/users/$DUMMY"

# ---------------------------------------------------------------- 2. security headers
headers=$(curl -sS -o /dev/null -m 15 -D - "$BASE/" 2>/dev/null | tr -d '\r')
if [ -z "$headers" ]; then
  record WARN "headers" "the home page did not answer, so the headers could not be read"
else
  has() { printf '%s' "$headers" | grep -qi "^$1:"; }
  has "strict-transport-security" \
    && record OK "header HSTS" "$(printf '%s' "$headers" | grep -i '^strict-transport-security:' | cut -d' ' -f2-)" \
    || record CRITICAL "header HSTS" "missing - a browser will not insist on https"
  has "x-content-type-options" \
    && record OK "header X-Content-Type-Options" "present" \
    || record WARN "header X-Content-Type-Options" "missing"
  if has "x-frame-options" || printf '%s' "$headers" | grep -qi "content-security-policy:.*frame-ancestors"; then
    record OK "header framing" "the page cannot be framed by another site"
  else
    record WARN "header framing" "neither X-Frame-Options nor a CSP frame-ancestors"
  fi
  if has "content-security-policy"; then
    record OK "header CSP" "present"
  else
    record WARN "header CSP" "no Content-Security-Policy"
  fi
  server=$(printf '%s' "$headers" | grep -i '^server:' | cut -d' ' -f2-)
  if [ -z "$server" ]; then
    record OK "server header" "not disclosed"
  elif printf '%s' "$server" | grep -qiE 'kestrel|nginx/[0-9]|apache/[0-9]|iis/[0-9]'; then
    record WARN "server header" "discloses the software and version: $server"
  else
    record OK "server header" "$server"
  fi
fi

# ---------------------------------------------------------------- 3. TLS
host="${BASE#https://}"
host="${host%%/*}"
if ! command -v openssl > /dev/null; then
  record WARN "TLS" "openssl is not on this runner, so the certificate was not checked"
else
  cert=$(echo | timeout 20 openssl s_client -connect "$host:443" -servername "$host" 2>/dev/null)
  if [ -z "$cert" ]; then
    record CRITICAL "TLS" "no TLS handshake with $host:443"
  else
    if printf '%s' "$cert" | grep -q 'Verify return code: 0 (ok)'; then
      record OK "TLS chain" "verified against the system store"
    else
      record CRITICAL "TLS chain" "$(printf '%s' "$cert" | grep 'Verify return code' | head -1)"
    fi
    end=$(printf '%s' "$cert" | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2-)
    if [ -n "$end" ]; then
      end_epoch=$(date -d "$end" +%s 2>/dev/null || echo 0)
      now_epoch=$(date +%s)
      days=$(( (end_epoch - now_epoch) / 86400 ))
      if [ "$days" -lt 0 ]; then
        record CRITICAL "TLS expiry" "the certificate expired $(( -days )) days ago"
      elif [ "$days" -lt 14 ]; then
        record CRITICAL "TLS expiry" "the certificate expires in $days days ($end)"
      else
        record OK "TLS expiry" "$days days left ($end)"
      fi
    else
      record WARN "TLS expiry" "the certificate's end date could not be read"
    fi
  fi
  for old in tls1 tls1_1; do
    if echo | timeout 15 openssl s_client -connect "$host:443" -servername "$host" -"$old" 2>/dev/null | grep -q 'Cipher is'; then
      record CRITICAL "TLS version" "$old is still accepted"
    else
      record OK "TLS version" "$old refused"
    fi
  done
fi

# ---------------------------------------------------------------- 4. http redirects
redirect=$(curl -sS -o /dev/null -m 15 -w '%{http_code} %{redirect_url}' "http://$host/" 2>/dev/null)
code="${redirect%% *}"; to="${redirect#* }"
case "$code" in
  30*) case "$to" in
         https://*) record OK "http redirect" "$code to $to" ;;
         *) record WARN "http redirect" "$code to $to, which is not https" ;;
       esac ;;
  *) record WARN "http redirect" "plain http answered $code instead of redirecting" ;;
esac

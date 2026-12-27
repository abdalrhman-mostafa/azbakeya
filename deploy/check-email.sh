#!/usr/bin/env bash
#
# Does this host's mail actually leave?
#
# The site swallows a failed send on purpose - "a mail server that is down must never turn a created
# account into a 500" - so from outside, a working mailbox and a broken one look identical: the
# request succeeds either way. This script is the only place that can tell them apart, because it is
# the only place with the credentials and the network path the API uses.
#
# It reads the deployment's .env, opens the same SMTP connection the API opens, and sends one message
# to the sender's own address. Every server response is printed; the password never is. If the server
# refuses, its own words are the answer.
#
# Run by .github/workflows/email-check.yml over SSM. It changes nothing: one message, to the address
# the site already sends from.

set -euo pipefail

: "${DEPLOY_PATH:?DEPLOY_PATH must be set}"
cd "$DEPLOY_PATH"

log() { printf '%s  %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
die() { printf '%s  FAILED: %s\n' "$(date -u +%H:%M:%SZ)" "$*" >&2; exit 1; }

env_value() {
  [ -f "$DEPLOY_PATH/.env" ] || return 0
  sed -n "s/^$1=//p" "$DEPLOY_PATH/.env" | tail -n1 | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

PROVIDER="$(env_value EMAIL_PROVIDER)"
HOST="$(env_value EMAIL_SMTP_HOST)"
PORT="$(env_value EMAIL_SMTP_PORT)"; PORT="${PORT:-587}"
USER="$(env_value EMAIL_SMTP_USERNAME)"
PASS="$(env_value EMAIL_SMTP_PASSWORD)"
FROM="$(env_value EMAIL_FROM_ADDRESS)"
NAME="$(env_value EMAIL_FROM_NAME)"
SECURITY="$(env_value EMAIL_SMTP_SECURITY)"; SECURITY="${SECURITY:-starttls}"
BASE="$(env_value APP_BASE_URL)"

log "provider=${PROVIDER:-unset} host=${HOST:-unset} port=$PORT user=${USER:-unset} from=${FROM:-unset} security=$SECURITY name=${NAME:-unset} app=$BASE"
log "password: $([ -n "$PASS" ] && echo "set, ${#PASS} characters" || echo "NOT SET")"

[ -n "$HOST" ] || die "EMAIL_SMTP_HOST is not in $DEPLOY_PATH/.env: the API is on the console sender and nothing has ever left this host"
[ -n "$FROM" ] || die "EMAIL_FROM_ADDRESS is not in $DEPLOY_PATH/.env"

# The container is the environment the API actually runs in: whatever the .env says, the API reads
# what compose handed it. Print the three that decide the sender, as the container sees them.
if docker compose -f compose.prod.yml ps -q api >/dev/null 2>&1; then
  log "inside the api container:"
  docker compose -f compose.prod.yml exec -T api printenv 2>/dev/null \
    | grep -E '^Email__(Provider|FromAddress|FromName|Smtp__Host|Smtp__Port|Smtp__Security|Smtp__Username)=' \
    | sed 's/^/  /' || log "  (could not read the container's environment)"
fi

python3 - "$HOST" "$PORT" "$USER" "$PASS" "$FROM" "$NAME" "$SECURITY" <<'PY'
import smtplib, ssl, sys

host, port, user, password, sender, name, security = sys.argv[1:8]
port = int(port or 587)
name = name or "Azbakeya"
print(f"connecting to {host}:{port}, security={security}")
try:
    if security.lower() in ("ssl", "tls", "smtps"):
        server = smtplib.SMTP_SSL(host, port, timeout=25)
    else:
        server = smtplib.SMTP(host, port, timeout=25)
    code, banner = server.ehlo()
    print(f"EHLO: {code} {banner.decode(errors='replace') if isinstance(banner, bytes) else banner}")
    if security.lower() == "starttls":
        server.starttls(context=ssl.create_default_context())
        code, banner = server.ehlo()
        print(f"EHLO after STARTTLS: {code}")
    if user:
        server.login(user, password)
        print("AUTH: accepted")
    message = (
        f"From: {name} <{sender}>\r\n"
        f"To: {sender}\r\n"
        "Subject: Azbakeya email check\r\n"
        "MIME-Version: 1.0\r\n"
        "Content-Type: text/plain; charset=utf-8\r\n"
        "\r\n"
        "This is the host's own check that the site can send mail. Nothing to do.\r\n"
    )
    refused = server.sendmail(sender, [sender], message)
    server.quit()
    if refused:
        print(f"SENT but some recipients were refused: {refused}")
    else:
        print(f"SENT: the server accepted one message to {sender}")
except smtplib.SMTPAuthenticationError as e:
    print(f"AUTH REFUSED: {e.smtp_code} {e.smtp_error.decode(errors='replace') if isinstance(e.smtp_error, bytes) else e.smtp_error}")
except smtplib.SMTPRecipientsRefused as e:
    print(f"RECIPIENT REFUSED: {e.recipients}")
except smtplib.SMTPSenderRefused as e:
    print(f"SENDER REFUSED: {e.smtp_code} {e.smtp_error}")
except smtplib.SMTPResponseException as e:
    print(f"SMTP ERROR: {e.smtp_code} {e.smtp_error}")
except Exception as e:
    print(f"COULD NOT CONNECT: {type(e).__name__}: {e}")
PY

log "done"

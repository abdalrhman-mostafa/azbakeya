# Deploying Azbakeya

The runbook for putting the site on a real server at azbakeya.com. Everything here is a step you run
or a thing you create; nothing in the repository deploys itself.

What the stack looks like when it is up:

```
browser ──https──▶ Caddy (80/443) ──/api/*, /health*──▶ api:8080 ──▶ postgres
                                  └──everything else──▶ frontend:3000
                                                          worker ──▶ postgres
```

One host, five containers, defined in `compose.prod.yml`. Caddy terminates TLS and is the only
container reachable from the internet; the API is never published directly, which is what keeps its
per-client rate limit honest (it trusts exactly one proxy hop, Caddy's fixed address).

The development setup is unchanged: `azbakeya-backend/docker-compose.yml` and `RUN.md` still describe
running it locally.

---

## 0. What you have to obtain yourself

Nothing below can be created from the code, and each one is needed in this order.

| What | Where | Needed for | Blocks launch |
| --- | --- | --- | --- |
| A server (2 vCPU / 4 GB, Ubuntu 24.04) | Hetzner, DigitalOcean, Contabo, any VPS | everything | yes |
| DNS control for azbakeya.com | the registrar the domain is at | TLS, links in email | yes |
| An SMTP account and a verified sending domain | Resend, Postmark, Brevo, Mailgun, Amazon SES, or your own mail server | verification and password-reset mail | yes |
| A Cloudflare R2 bucket plus an API token, and a public hostname for it | Cloudflare dashboard | photo uploads | yes |
| A Google OAuth client (optional) | Google Cloud console | "Continue with Google" | no |
| An OpenAI-compatible vision key (optional) | OpenAI or compatible | "Add from a photo" | no |

The domain is registered and currently parked (www answers with a Namecheap parking page). The server
and the SMTP account are the two things a launch cannot happen without: without mail, nobody can
reset a password, and without R2 nobody can add a photo.

---

## 1. The server

You can also stand this host up with Terraform instead of doing this step by hand: see `infra/README.md`.

Ubuntu 24.04, 2 vCPU and 4 GB of RAM is comfortable (the Next build is the memory-hungry step; 2 GB
works with swap). Docker and the compose plugin:

```bash
sudo apt update && sudo apt upgrade -y
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"      # then log out and back in
```

Firewall: allow 22, 80 and 443 only.

```bash
sudo ufw allow 22/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw enable
```

## 2. DNS

At the registrar, replace the parking records:

| Type | Name | Value |
| --- | --- | --- |
| A | `@` | the server's IPv4 address |
| A | `www` | the server's IPv4 address |
| AAAA | `@`, `www` | the server's IPv6 address, if it has one |

Wait for the records to resolve (`dig +short azbakeya.com`) before starting Caddy: Let's Encrypt has
to reach the server on port 80 to issue the certificate, and it cannot if DNS still points at the
parking page.

`www` needs one extra block in `Caddyfile` (it is written out there, commented): uncomment it if you
want www to redirect to the apex rather than fail the handshake.

## 3. Email

Create the sending domain at your provider and add the SPF and DKIM records it gives you; without
them, mail from the site lands in spam or is refused. Then note:

- the SMTP host and port (587 with STARTTLS is the usual choice),
- the SMTP username and password,
- the From address, which must be on the domain you verified (`no-reply@azbakeya.com`).

Send yourself one message from the provider's own test button before going further. If that does not
arrive, nothing the site sends will.

## 4. Photo storage (an S3-compatible bucket)

Any S3-compatible bucket works: Cloudflare R2, AWS S3, Backblaze B2. The bucket stays **private**.

1. Create a bucket, for example `azbakeya-photos`.
2. Create a token with **Object Read & Write** on that bucket. Note the Access Key ID, the Secret
   Access Key, and the S3 endpoint (`https://<account-id>.r2.cloudflarestorage.com` for R2, nothing
   for AWS S3).
3. Do not give the bucket a public hostname and do not open its policy. The browser never talks to
   the bucket: the API holds the credentials, the sell form uploads through `PUT /api/uploads/...`,
   and every cover is read back through `GET /api/uploads/...`. `Storage__PublicBaseUrl` is ignored
   for that reason.
4. No CORS policy is needed, for the same reason: nothing the browser sends goes to the bucket, and
   the site's CSP (`connect-src 'self'`) would refuse it if it tried.

## 5. Google sign-in (optional)

Google Cloud console → Credentials → OAuth client ID → Web application:

- Authorised JavaScript origin: `https://azbakeya.com`
- Authorised redirect URI: `https://azbakeya.com/api/auth/google/callback`

Both must match `GOOGLE_REDIRECT_URI` and `SITE_ORIGIN` character for character. Leave the client id
empty to switch the flow off; the login page then says sign-in with Google is not configured.

## 6. Put the code on the server

The repository is private. Use a read-only deploy key rather than a personal token:

```bash
ssh-keygen -t ed25519 -C "azbakeya-deploy" -f ~/.ssh/azbakeya_deploy -N ""
cat ~/.ssh/azbakeya_deploy.pub
```

Add that public key in GitHub: repository → Settings → Deploy keys → Add deploy key (leave "Allow
write access" off). Then:

```bash
git clone git@github.com:abdalrhman-mostafa/azbakeya.git /srv/azbakeya
cd /srv/azbakeya
cp .env.example .env
chmod 600 .env
```

Fill `.env` in. The compose file refuses to start without `POSTGRES_PASSWORD`, `SITE_ORIGIN`,
`EMAIL_FROM_ADDRESS` and `EMAIL_SMTP_HOST`, which is deliberate: a stack that boots with half its
settings is a stack that fails in front of a customer instead of here.

Generate the database password rather than inventing one:

```bash
openssl rand -base64 32
```

## 7. First boot

```bash
cd /srv/azbakeya
docker compose -f compose.prod.yml up -d --build
```

The first build takes a few minutes (the Next build dominates). The API applies the database
migrations on boot, so a fresh volume comes up complete. Watch it come up:

```bash
docker compose -f compose.prod.yml ps
docker compose -f compose.prod.yml logs -f api
```

`ps` should show `healthy` for postgres, api and frontend. If the API exits, its log names the
setting that is wrong.

## 8. Check it, in this order

**The site answers over TLS.** The first request also triggers the certificate:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://azbakeya.com/
curl -sS https://azbakeya.com/health
```

Expect `200` and `{"status":"ok"}`.

**The pages carry their headers:**

```bash
curl -sSI https://azbakeya.com/ | grep -i -E 'strict-transport|x-frame-options|content-security-policy'
```

**The proxy chain is real, not assumed.** This is the check that matters most: the API must see the
visitor's address, not Caddy's, or the login limiter is one shared bucket again. Send eleven login
attempts with a forged `X-Forwarded-For` each time. If the API believed the forged header, every
request would land in its own bucket and none would be limited; if the chain is right, Caddy replaces
the header with the real address and the eleventh request is refused:

```bash
for i in $(seq 1 12); do
  printf '%s ' "$i"
  curl -s -o /dev/null -w '%{http_code}\n' -X POST https://azbakeya.com/api/auth/login \
    -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: 203.0.113.$i" \
    -d '{"email":"nobody@example.com","password":"Passw0rd1"}'
done
```

Expect `401` for the first ten and `429` on the eleventh. If you get twelve `401`s, stop and read the
note under Troubleshooting.

**A photo can be uploaded, and only up to the size the API approved.** Register an account, confirm
the email that arrives, post a listing with one photo, and look at the image. Then the ceiling: ask
for a presigned URL with a small size and try to upload more bytes than that. The bucket should
refuse with `403` (a signature mismatch, because the size is signed). Without this check the ceiling
is a claim rather than a fact.

**Mail arrives.** Register with a real address you can read. The verification link should arrive
within a minute. If nothing arrives, `docker compose -f compose.prod.yml logs api | grep -i email`
shows whether the sender was called and what the provider answered.

## 9. The first administrator

There is no admin UI and no way to register an ADMIN account, on purpose. Grant it by hand:

```bash
docker compose -f compose.prod.yml exec postgres \
  psql -U azbakeya -d azbakeya -c \
  "update auth.users set account_type = 'ADMIN' where email = 'you@example.com';"
```

The account keeps its session; the change applies on the next request. Treat this as a two-person,
logged step (see `azbakeya-backend/docs/SECURITY.md`).

## 10. Keeping it running

**Backups.** The database is the only state that is not in git. A daily dump, kept off the server:

```bash
mkdir -p /srv/backups
docker compose -f /srv/azbakeya/compose.prod.yml exec -T postgres \
  pg_dump -U azbakeya -d azbakeya -Fc > /srv/backups/azbakeya-$(date +%F).dump
```

Put that in root's crontab for 03:00, and copy the files somewhere else (another machine, object
storage). A backup that lives only on the server is not a backup.

**Deploys happen on a tag, not on a push.** A push to main runs the tests and stops there. A tag
whose name starts with `v` runs the same tests and then deploys: CI builds the three images, pushes
them to the registry under the tagged commit's SHA, and the deploy job pulls them here, restarts only
the services whose image or settings changed, and waits for `/health`. Any other tag name does
nothing. Nothing is built on this host any more.

**Releasing.** Two commands, from the commit you want live:

```bash
git tag v0.1.0
git push origin v0.1.0
```

That is the whole procedure: the tag is the release, and it must point at a commit whose tests pass,
because the same workflow runs before the deploy job. Three ways to tell the deploy that follows is
the one for that tag:

- The Actions run is named for the tag, and its `Deploy to production through SSM` job is the last
  one in it.
- `/health` returns the commit the tag points at, so `git rev-parse v0.1.0^{commit}` and the
  `commit` field in `https://azbakeya.com/health` are the same string.
- The deploy log's first line names `DEPLOY_SHA`, the same commit.

Never move or delete a tag that has deployed: it is the record of what is on the server. A fix is a
new tag, one number up. Re-running a failed run by hand deploys that run's tag again, which is the
only case where the same tag deploys twice.

What the deploy needs on the server, and how to set it up once, is `deploy/README.md`; the short
version is five repository secrets and one `docker login ghcr.io` on this host.

**Rollback.** The deploy records the image set it is replacing before it changes anything, so going
back one release is one command:

```bash
cd /srv/azbakeya && ./rollback.sh
```

It recreates the three application containers from the previous images and waits for `/health`.
Migrations are forward-only, so a rollback that crosses a migration runs the older code against the
newer schema: fine for the additive migrations this project writes, not a substitute for a database
restore when the schema itself is what broke. Check what changed first.

**Logs.** `docker compose -f compose.prod.yml logs -f api` (and `frontend`, `caddy`). The API writes
no request bodies outside Development, so a reset link never reaches the log.

**Book covers.** The frontend keeps every resolved cover on disk, under the `covers` volume at
`/var/cache/azbakeya-covers` (set by `COVER_CACHE_DIR` in `compose.prod.yml`). It is a cache, not
state: it can be deleted at any time and the next page view rebuilds the part of it that page needs.
Keeping it is what stops a redeploy from sending the whole catalogue back to Open Library, so do not
put it on a `tmpfs`, and do not point two hosts at separate volumes unless you accept each host
resolving the catalogue once.

## 11. Troubleshooting

**Twelve 401s instead of a 429 in the check above.** The API is not reading `X-Forwarded-For`, so it
sees Caddy's address for everyone and the limiter is one bucket. Check that
`PROXY_KNOWN_PROXIES` in `.env` equals Caddy's `ipv4_address` in `compose.prod.yml` (172.28.0.254 by
default) and that both were changed together if you changed either. The API refuses to start on a
malformed address, so a typo shows up as an exit rather than as silent breakage.

**Photo upload fails with `403 SignatureDoesNotMatch` from R2.** The bucket is not honouring the
content-length the API signed into the URL. The site still works (the API checks the declared size at
presign and again at confirm), but the per-object ceiling is then only as good as the client's
honesty; the fix is a bucket-side size limit or switching the presign to a POST policy.

**Photo upload fails with a CORS error in the browser console.** The bucket's CORS policy is missing
or does not list `https://azbakeya.com`. See step 4.

**`ps` shows the API restarting.** `docker compose -f compose.prod.yml logs api` names the setting.
The usual ones: a wrong Postgres password (the volume keeps the password from the first boot;
changing `.env` afterwards does not change it), or a migration that failed.

**Certificate never issues.** DNS does not point at the server yet, or port 80 is blocked. Caddy
retries on its own; check `docker compose -f compose.prod.yml logs caddy`.

## 12. What this deployment does not include

- **Payments.** No provider is integrated, so ad campaigns cannot be activated and nothing can be
  billed.
- **Push notifications.** No provider; in-app notifications work.
- **A second server.** One host is a single point of failure. The database backup is what makes that
  survivable, not a second container.
- **Log aggregation and alerting.** Container logs on disk are all there is; `docker compose logs` and
  `journalctl` are the whole story.

# Azbakeya — the security pass before launch

Eight commits on `main`, from a read-only review of the whole codebase (API, migrations, worker,
Next app, docs). Nothing in the product changed: no page looks different, no listing behaves
differently, and the price and commission rules are untouched. What changed is who can read what,
who can write what, and what a bad deployment can leak.

The review was written against `07a95c1`; the fixes are on top of it, in the order it ranked them.

---

## 1. The rate limit was one bucket for the whole site

**What was wrong.** The limiter partitioned on the socket address, and the documented setup puts the
Next server in front of the API, so every visitor arrived from the proxy's address. The whole site
shared ten auth requests a minute: the eleventh login attempt from anyone locked out everyone, and
ten POSTs to `/api/auth/login` per minute was a trivial denial of service. The protection the limiter
was supposed to give did not exist.

**What it does now.**

- `UseForwardedHeaders` runs first and reads `X-Forwarded-For`, but only from proxies named in
  `Proxy:KnownProxies` (addresses) or `Proxy:KnownNetworks` (CIDR). With nothing configured the
  framework default stands and only loopback is trusted, which is exactly the local setup and trusts
  nothing a remote client can forge. `Proxy:ForwardLimit` is 1, so the right-most entry wins and
  anything the client wrote to its left is ignored.
- A mistyped address or network stops the API at startup with the setting named, instead of silently
  trusting nobody.
- The bucket is the policy, the route pattern and the address. Register, login, forgot and reset each
  keep their own budget, and `/API/Auth/Login` counts in the same bucket as `/api/auth/login`.
- Session and email-token rows now record the visitor rather than the proxy, because they read the
  same address.

`RUN.md` documents the four deployments (local, Compose, a proxy on the host, Cloudflare), and
`docker-compose.yml` trusts the container network it actually runs in.

## 2. Every seller's WhatsApp number could be harvested anonymously

**What was wrong.** `GET /api/users/{id}/public` was unauthenticated and returned the seller's
WhatsApp number and Facebook link, and `GET /api/listings` returns a seller id for every active
listing. Two anonymous requests per listing collected every seller's number on the platform, with no
account and no click.

**What it does now.**

- The public seller card publishes those two fields only for an account with at least one active
  listing. An account with nothing listed is a buyer, and a buyer's number is not the site's to hand
  out. A buyer opening a live listing still gets the seller's number, because that seller has one.
- Both routes carry a `public` rate limit: one bucket per address per route, 300 a minute by default.
  It is deliberately loose, because server-rendered browse pages call the API from the proxy's
  address and share that budget.
- `THREAT_MODEL.md` said contact details were not returned by the listing endpoints. It now says what
  the code does, and states plainly that a script walking the listings and then each seller card can
  still collect sellers' numbers: the rate limit slows that down, it does not stop it.

## 3. The pages could be framed

The API sent security headers; the HTML pages had none. Any site could put azbakeya.com in an iframe
with a button drawn over the real one, and the double-submit CSRF token does not help there because
the click is a real click in the real page.

`next.config.ts` now sends `X-Frame-Options: DENY`, a CSP with `frame-ancestors 'none'`,
`nosniff`, a Referrer-Policy, a Permissions-Policy (camera kept for the ISBN scanner, microphone and
geolocation refused), COOP, and HSTS in a production build. The CSP keeps script, style, font,
connect and frame sources on the site's own origin; `script-src` allows inline scripts because Next
inlines its own bootstrap.

Checked on a production build with headless Chrome over seven pages: no CSP violation, fonts and
layout rendering normally.

## 4. Reset and verification links went into the log

The console sender is the default and wrote the whole message, so a deployment that never configured
SMTP would put single-use password-reset links in its log. Outside Development the sender now writes
the envelope only, withholds the body, and says which variables to set; the API also warns at startup
when it is not on `smtp`.

Refusing to start in Production was the alternative. It would have broken the documented Compose
setup and the CI image job, which both run Production with no mail account, so the safer default is a
sender that cannot leak rather than an API that cannot boot.

## 5. Google sign-in worked as login CSRF

The callback checked the state row and nothing else, so a callback URL minted for the attacker's own
sign-in worked in a victim's browser: the victim ended up signed in as the attacker, and their next
listing landed in the attacker's account. The state row cannot catch that, because the row is
genuinely valid.

`/start` now also sets a short-lived HttpOnly `SameSite=Lax` cookie holding the same state, and the
callback refuses to continue unless the cookie and the query value match, in constant time. The
cookie is deleted on the way through either way, and a mismatch lands on the same `google=failed`
page as any other refused round trip.

## 6. The smaller ones

| Hole | What it does now |
| --- | --- |
| `GET /api/listings/{id}` opened a draft, a listing under review or a sold one to anyone with the link | The seller and an admin still see it; everyone else gets the same 404 as for a listing that never existed |
| The push-token upsert re-pointed a device token to whoever posted it last, so a known token took over another account's notifications | The conflict branch only touches a row that already belongs to the caller; someone else's token answers 409 |
| `POST /api/ads/events` took writes from anyone, and impressions and clicks are what a CPC or CPM campaign is billed on | Needs a signed-in viewer, behind the public rate limit |
| `/covers/{isbn}` and `/isbn/{isbn}` called Google Books with no limit, and its per-IP daily quota has no key | A fixed window per client and per route before any upstream call: 60 a minute per client, 240 a minute per route, 429 with Retry-After |

## 7. Housekeeping

- `azbakeya-backup-before-migrations.dump` was committed at the repository root. Removed.
- `docs/SECURITY.md` still said Google sign-in, email verification and password reset were not
  implemented. It now describes what the code does, including the OAuth state cookie, the email
  sender's Development-only body, and the frontend's headers.

## Tests

| Suite | What it covers |
| --- | --- |
| `RateLimitingApiTests` | A spent register budget leaves login answering; a peer that is not a configured proxy cannot spoof its address; a configured proxy is believed; the CIDR parser |
| `PublicSellerCardTests` | Nothing listed, a draft, and a live listing: which of them publish contact details |
| `GoogleSignInApiTests` | The state cookie is set and matches; a callback in another browser signs nobody in; a wrong cookie is refused; the right browser is signed in and cannot replay |
| `VisibilityAndTokenApiTests` | A draft is not opened by its link (seller, stranger, anonymous); a device token cannot be re-pointed; ad events need a session |
| `ConsoleEmailSenderTests` | The link is logged in Development and never outside it |

CI: frontend (lint, types, build), backend on PostgreSQL 16 (migrations, schema, idempotency, unit and
integration tests), and the Docker image built, started and migrated, all green on the final commit.

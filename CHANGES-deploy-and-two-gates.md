# Azbakeya — the deploy pass, and the last two findings

One commit on `main`. It does two things that belong together: it closes the two findings the
security review left open, and it builds everything a real deployment needs. Nothing in the product
changed shape: no page looks different, no price or commission rule was touched, and a verified
seller cannot tell the difference.

---

## 1. An upload URL was a blank cheque

**What was wrong.** The presign route signed a plain PUT. The size the client claimed was checked at
presign and again at confirm, but the confirm call is the client's to make: anyone could ask for a
5 MB slot and PUT 5 GB into the bucket without ever confirming it. The photo cap counted confirmed
photos, so presigning had no ceiling at all. The review ranked it medium-low because the worker
deletes unreferenced objects after a day - but that day of storage is billed to the owner, and a
loop could spend a lot of it.

**What it does now.**

- The size is part of the signature. `R2ObjectStorage.CreateUploadUrl` writes the declared byte count
  into `Content-Length` on the presigned request, so the bucket refuses an object larger than the one
  the API approved. A signed header that does not match is a signature failure, not a warning.
- The local Development stand-in behaves the same way: the token is issued with the size, and the PUT
  is cut off at that many bytes.
- Presign requests carry their own limit, `RateLimiting:UploadPermitLimit` (60 per 10 minutes,
  counted per signed-in person), so a loop cannot mint an unlimited number of URLs.
- A presigned upload with no size is refused outright rather than defaulting to something.

The ceiling is enforced by the bucket, not trusted from the browser. `R2ObjectStorageTests` asserts
the signed headers, which is the only part of this a test can prove without a real bucket.

## 2. An unconfirmed address could publish

**What was wrong.** `email_verified_at` fed a claim and a field in the response body, and nothing
else. A throwaway address and an eight-character password could post listings and message sellers
immediately, which is the cheapest possible setup for spam, phone harvesting and fraud.

**What it does now.**

- A `VerifiedEmail` policy (signed in, and `email_verified` is true) guards the actions that put
  something into the marketplace or into someone else's inbox: creating, editing and changing the
  status of a listing, its photos, the bulk import, the shelf scan, opening a conversation, sending a
  message, and proposing, countering or accepting an exchange.
- Browsing, reading listings, the public seller card and managing your own profile stay open. A
  marketplace nobody can look at is not safer.
- The refusal is a 403 with a body the site can show - `code: "email_unverified"` and a sentence
  naming what to do - instead of the framework's empty 403, which the sell form could only render as
  "Request failed (403)". `EmailVerificationResultHandler` writes that body for this policy only.
- The claim is re-read from the account row on every request, so confirming an address takes effect
  on the next call with no new session. `VerifiedEmailApiTests` covers the refusal, the message, the
  open reads and the same-client transition.

The Development seed already confirms its accounts' addresses, and the integration suite's helpers
now do the same through `ApiFactory.MarkEmailVerifiedAsync`, so every existing test still acts as an
ordinary verified seller.

## 3. The deployment

Nothing in the repository deployed anywhere. There was a Dockerfile for the API and worker, a
development compose file for Postgres, the API and the worker, and a runbook for running the whole
thing locally. No frontend image, no production compose file, no proxy, no environment template for
a real server.

- **`azbakeya-frontend/Dockerfile`** - two stages, `npm ci` from the lockfile, the production build,
  then `next start` as a non-root user with a healthcheck. `API_ORIGIN` is a build argument because
  Next compiles the `/api` rewrite into the build.
- **`compose.prod.yml`** - postgres, api, worker, frontend and Caddy, with restart policies,
  healthchecks, a named volume for Postgres and a fixed subnet. Nothing but Caddy is published. The
  API's `Proxy__KnownProxies` names Caddy's fixed address, which is what keeps the per-client rate
  limit from collapsing back into one bucket - the bug the previous pass fixed.
- **`Caddyfile`** - TLS for the domain, `/api/*` and `/health*` straight to the API, everything else
  to Next. One proxy hop, so one address for the API to trust.
- **`.env.example`** - every variable a real deployment needs, one comment each.
- **`DEPLOY.md`** - the runbook: what to obtain, the order to do it in, the commands, and the checks
  that prove it worked, including the forged-header check that tells a real proxy chain from an
  assumed one.
- **CI** - a new job builds the two images, starts the whole production stack behind Caddy on plain
  HTTP, and then asks it the questions that matter: does the site answer, does `/api/*` reach the
  API, does the API see the visitor rather than the proxy, and does an unconfirmed account get
  refused end to end.
- The API image gained `curl` and a healthcheck, which is what the compose healthcheck uses.

## What this pass deliberately did not do

- No payment provider, no push provider: both were already out of scope and nothing here changes
  that.
- No per-account cap on listings for individuals. The threat model still lists it, and it is the one
  remaining item on that list that a launch would want.
- No image re-encode or malware scan. Type and size are checked; the bytes are not.
- The committed database dump is still in git history. Removing it needs a force-push, which is the
  owner's call.

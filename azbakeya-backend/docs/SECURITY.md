# Security

This document describes what the Azbakeya codebase actually does today. It is not a claim that
Azbakeya is secure, compliant or audited. Every section separates four things:

- **Implemented**: behaviour in this repository, covered by tests where noted.
- **Operational**: a procedure the administrators must run; nothing in the code enforces it.
- **Counsel**: needs review by an Egyptian lawyer before it can be relied on.
- **Registration**: needs a permit, registration or filing with an authority.

## Authentication

**Implemented**
- Passwords are hashed with Argon2id (m = 19456 KiB, t = 2, p = 1, 16-byte salt, 32-byte hash) and
  stored in PHC string format, so the parameters travel with each hash and can be raised later
  without breaking old passwords.
- Sessions are a 256-bit random token in an `azb_session` cookie, `HttpOnly`, `SameSite=Lax`, and
  `Secure` outside Development. Only the SHA-256 hash of the token is stored, in
  `auth.user_sessions`.
- The account row is re-read on every authenticated request, so a suspension or ban takes effect on
  the next call. Tested in `TrustAndSafetyTests.Suspended_User_Loses_Access_Immediately`.
- Login does a dummy hash verification for unknown emails so response time does not reveal whether
  an address exists.
- Wrong credentials return the same 401 whether the email is unknown or the password is wrong.

- Email verification: registration sends a single-use link that lives `Email:VerifyTokenHours`
  (default 24), and `POST /api/auth/email/verify/confirm` spends it. A signed-in account can ask for
  another from `/profile`. Tested.
- Password reset: `POST /api/auth/password/forgot` answers the same 202 whether or not the address
  exists; `POST /api/auth/password/reset` spends a single-use token that lives
  `Email:ResetTokenMinutes` (default 60) and revokes every session on the account. Tested.
- Google sign-in: the authorization-code flow with PKCE. The callback requires both the `state` row
  written by `/start` and a short-lived HttpOnly cookie holding the same state, so a callback link
  minted for someone else's sign-in cannot sign this browser into that account (login CSRF). An
  address is linked to an existing account only when Google reports it verified. Tested in
  `GoogleSignInApiTests`.

**Not implemented**
- Phone OTP. `auth.otp_codes` exists in the schema and nothing writes to it.
- No MFA.

**Operational**
- An account is only as trustworthy as its unverified email until the OTP flow exists. Support staff
  must not treat an account as verified.

## Authorisation

**Implemented**
- Seller-scoped routes check ownership server-side on every call: editing, status changes, photo
  upload, favourite removal, exchange participation and chat participation all return 403 for a
  non-owner rather than 404.
- Publishing needs a confirmed address. Posting or editing a listing, uploading its photos, the
  bulk import, the shelf scan, opening a conversation, sending a message and proposing, countering
  or accepting an exchange all sit behind the `VerifiedEmail` policy. An account whose address is
  unconfirmed can browse, read listings and manage its own profile; it cannot put anything into the
  marketplace or into another person's inbox. Tested in `VerifiedEmailApiTests`.
- Moderation routes sit behind an `Admin` policy that requires the ADMIN account type claim. Tested.
- A seller cannot report their own listing, cannot propose an exchange against their own book, and
  cannot open a chat about their own listing.

**Operational**
- Granting ADMIN is a manual database change today. There is no admin-management UI and no audit of
  who granted it. Until that exists, treat ADMIN grants as a privileged, logged, two-person step.

## Session and request protection

**Implemented**
- CSRF: double-submit. `GET /api/auth/csrf` sets a readable `azb_csrf` cookie; every unsafe `/api`
  request must send the same value in `X-CSRF-Token`, compared in constant time. Login, register,
  csrf and the Google routes are exempt. Tested.
- Rate limiting: a fixed one-minute window, counted per route and per client address. The auth
  routes (register, login, forgot, reset, verification resend) get `RateLimiting:AuthPermitLimit`
  (default 10); the public seller card and listing list get `RateLimiting:PublicPermitLimit`
  (default 300). Separate buckets per route mean a burst of registrations cannot lock people out of
  logging in. Tested in `RateLimitingApiTests`.
- The client address is read from `X-Forwarded-For` only when the peer is a proxy named in
  `Proxy:KnownProxies` or `Proxy:KnownNetworks`; nothing but loopback is trusted by default, so a
  client cannot choose its own address or its own bucket. A mistyped entry stops the API at startup.
  Documented in `RUN.md`.
- The Next app sends its own headers on every HTML route (`next.config.ts`): `X-Frame-Options: DENY`,
  a CSP whose `frame-ancestors 'none'` keeps the site out of anyone's iframe, `nosniff`, a
  Referrer-Policy, a Permissions-Policy that keeps the camera for the ISBN scanner and refuses the
  microphone and geolocation, and HSTS in a production build. The CSP keeps script, style, font,
  connect and frame sources on the site's own origin; `script-src` allows inline scripts because
  Next inlines its own bootstrap, and allows `eval` only while the dev server runs, because React's
  development build needs it. The built site's policy has no `unsafe-eval`, so an injected string
  cannot become code there.
- Response headers on every API response: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`,
  `Permissions-Policy` denying camera, microphone and geolocation, a deny-all `Content-Security-Policy`
  for the API surface, and HSTS outside Development.
- CORS is an allowlist from configuration with credentials enabled; an empty allowlist means no
  cross-origin access at all.

**Operational**
- The frontend is a separate origin in development. In production it should be served from the same
  site as the API so `SameSite=Lax` cookies are actually sent. If it must be cross-site, the cookie
  policy needs revisiting, and that is a decision with a security cost.

## Data access and storage

**Implemented**
- Every query is Dapper with parameters. There is no string-concatenated SQL and no ORM.
- Object storage is Cloudflare R2 through presigned PUT URLs valid for 15 minutes by default. The
  browser uploads directly; the API never proxies image bytes. A confirm call checks the object's
  real content type and size before a photo row is written, and deletes the object if it fails.
- The upload size is a ceiling, not a claim. The presign route refuses a declared size over
  `Storage:MaxUploadBytes` and signs that exact number into the URL, so R2 refuses an object larger
  than the one the API approved; the confirm route checks the real size again. Presign requests are
  also limited per account (`RateLimiting:UploadPermitLimit`, 60 per 10 minutes), so a loop cannot
  mint URLs without bound. Tested in `R2ObjectStorageTests` and `LocalObjectStorageTests`.
- Photo keys are generated server-side under `listings/{listingId}/{random}`, so a client cannot
  choose its own key or overwrite someone else's object.

**Not implemented**
- No antivirus or content scanning on uploads. Only type and size are checked.
- No image re-encoding, so metadata inside a JPEG (including GPS) survives.
- No signed URLs for reading; photos are served from the bucket's public base URL.

**Operational**
- Bucket CORS, cache rules and public access are configured in Cloudflare, not here. Whoever holds
  the R2 account holds the images.

## Money

**Implemented**
- Nothing in this codebase charges anyone. Campaigns and subscriptions cannot be activated without a
  `PAID` billing status, and no code sets that status.
- There is no buyer-to-seller payment and no checkout. The brief forbids one.

**Not implemented**
- No payment provider integration (Paymob, Fawry, InstaPay). No reconciliation, no refunds.

**Registration / Counsel**
- Accepting card payments in Egypt requires a merchant account with a licensed PSP and compliance
  with the Central Bank of Egypt's e-payment rules. That is a business step, not a code change.

## Logging and monitoring

**Implemented**
- Structured request logging from ASP.NET Core, and explicit log lines for migration results and
  worker job outcomes.
- The console email sender is the default and sends nothing. It writes the whole message, link
  included, only in Development, which is how the flows work on a fresh checkout; outside Development
  it writes the envelope and withholds the body, so a verification or reset link never reaches a log.
  The API warns at startup when it is not on `smtp` outside Development.
- `moderation.actions` records every admin action with the admin id, the target and a reason.

**Not implemented**
- No centralised log shipping, no alerting, no metrics endpoint, no audit trail for non-admin
  privileged operations.

**Operational**
- Someone must read the logs. Today that is a manual step.

## Dependency and build hygiene

**Implemented**
- `dotnet build` reports NuGet vulnerability advisories (NU1903) on transitive packages. They are
  visible in every build, not suppressed.

**Operational**
- These advisories must be triaged and patched on a schedule. As of this writing they are
  Microsoft.OpenApi 2.0.0 and Microsoft.Bcl.Cryptography 10.0.2.

## What this document is not

It is not a penetration test, a compliance certificate, or a statement that the system is safe to
launch. It is an honest inventory written by the person who built the code.

# Threat model

Scope: the Azbakeya API and worker in this repository, plus the object storage they depend on. The
frontend is in scope only where it holds data.

Method: enumerate the assets, then the actors, then the ways the current design fails or holds.

## Assets

1. Account credentials and session tokens.
2. Personal data: name, email, phone, WhatsApp number, district, optional Facebook URL.
3. Listing content and photos, including anything visible in a photograph.
4. Chat messages between buyers and sellers.
5. Exchange commitments: which book is promised to whom.
6. Moderation records, including who reported whom.
7. Advertising money: campaign budgets and billing state.
8. The admin capability itself.

## Actors

- Anonymous visitor: can read the public catalogue and public store pages.
- Registered individual: can list, favourite, chat, propose exchanges, report listings.
- Bookstore: the same, plus a store profile, branches and campaign drafts.
- Suspended or banned user: must be treated as an attacker with a valid password.
- Admin: trusted, but a compromised admin is the worst case.
- Scraper: wants the whole catalogue and every seller's contact details.
- Malicious seller or buyer: wants to commit a book to two exchanges, or to keep a book and the cash.

## Threats and current posture

### Credential stuffing and brute force
Rate limiting is 10 requests per minute per IP on auth routes. That slows a single-source attack; it
does nothing against a distributed one, and it keys on IP, so shared NATs are punished first.
No account lockout, no breached-password check, no MFA. **Gap.**

### Session theft
Tokens are 256-bit, stored only as SHA-256, in an HttpOnly cookie. There is no rotation on privilege
change and no device list, so a stolen token stays valid until it expires (30 days by default). A
suspended account loses access immediately because the user row is re-read per request. **Partial.**

### Enumeration of users
Registration reveals that an email or phone is taken through a 409. Login does not reveal it. The
public store page exposes a store's name and branches, which is intended, but it also confirms that
a given user id exists. **Accepted risk; document it.**

### Scraping the catalogue
The public search endpoint is unauthenticated, so the active catalogue can be pulled page by page
(60 listings at a time). It is rate limited per address and per route (`RateLimiting:PublicPermitLimit`,
default 300 a minute), which slows a script down without stopping a patient one. Pulling a public
catalogue is a business question more than a security one; a stricter cap belongs in front of the API
(Cloudflare) if it matters. **Accepted, with the rate limit as the mitigation.**

### Contact harvesting
The listing endpoints return a seller id, never a contact detail. The public seller card
(`GET /api/users/{id}/public`) returns the WhatsApp number and Facebook link only for an account that
has at least one active listing, so walking every user id no longer collects the details of people who
never listed anything. A script that walks the listings and then each seller's card can still collect
the sellers' numbers: that is the cost of a marketplace where the buyer contacts the seller directly.
The `public` rate limit applies to both routes. **Accepted, with the rate limit as the mitigation.**

### Exchange double-commit
This is the highest-value integrity threat: promising one book to two people. Defence is two partial
unique indexes plus a transaction that locks the proposal and every listing involved with
`for update`. Tested in both directions: the same offered book into two exchanges, and one target
accepted twice. The second attempt fails with 409 and the losing listing stays ACTIVE. **Held.**

### Lost-update on listing status
Two requests moving the same listing to SOLD and EXCHANGED would both succeed today: the status
update is a single UPDATE without a version check. The transition whitelist stops nonsense moves but
not two valid ones racing. Low harm, but it is a real race. **Gap.**

### Authorisation bypass
Every seller route re-checks ownership from the session's user id, never from a body field. The
integration suite asserts 403 for a non-owner on edit and status change. **Held.**

### Privilege escalation to admin
ADMIN is a column value, granted manually. There is no endpoint that can change `account_type`, so
an attacker cannot self-promote through the API. A SQL injection or a compromised database would.
**Held at the API layer.**

### Malicious upload
Size is bounded twice, on the server: the API refuses a declared size over `Storage:MaxUploadBytes`
and signs that exact number into the presigned URL, so the bucket refuses an object larger than the
one it was asked for; and presign requests are limited per account (`RateLimiting:UploadPermitLimit`,
60 per 10 minutes by default), so a loop cannot mint an unlimited number of URLs. What the API cannot
see is the bytes themselves. Type is verified after upload by reading the object's metadata, and the
object is deleted if it fails. There is no malware scan and no re-encode, so a polyglot file or a
JPEG with an embedded payload reaches the bucket. The bucket serves images only; if it ever serves
`text/html`, that becomes script execution on the storage domain. **Partial; keep the bucket
content-type locked.**

### Injection
All SQL is parameterised Dapper. Sort order is a whitelist, not interpolated. The only dynamic SQL is
a column list built from a fixed set of string literals in the repository. **Held.**

### CSRF
Double-submit with constant-time compare on every unsafe `/api` request. An attacker who can set
cookies on the site (subdomain takeover) can defeat double-submit; there is no origin check as a
second factor. **Partial.**

### Denial of service
No global request limit, no query cost limit on search, no cap on how many listings one account may
create (only bookstores have a cap). A single account could create unlimited listings. **Gap.**

### Insider and admin abuse
Every admin action writes a `moderation.actions` row with a reason, which gives after-the-fact
accountability. Nothing prevents an admin from hiding a competitor's listing; the record only shows
that they did. **Partial; needs a policy, not code.**

### Data exfiltration through logs
Errors are handled by ASP.NET Core's problem-details middleware, which returns a trace id rather than
a stack trace outside Development. Connection strings are never logged. **Held, but not audited.**

## Threats deliberately out of scope today

- Nation-state adversaries.
- Physical access to the database server.
- Supply-chain compromise of NuGet packages beyond the advisories the build already reports.

## Top five things to fix before launch

1. Rate-limit the public search and cap listings per account. (Search is limited; the per-account cap
   is still only there for bookstores.)
2. Phone OTP. Email verification now gates listing, messaging and exchange proposals; an account
   with an unconfirmed address can browse and read but cannot publish.
3. Add a version check or `SELECT ... FOR UPDATE` on listing status transitions.
4. Re-encode uploaded images and scan them, or at minimum strip metadata.
5. Add an audit trail for admin grants and a second pair of eyes on them.

None of these is a substitute for an independent security review, which has not been done.

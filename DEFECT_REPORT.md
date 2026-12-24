# DEFECT_REPORT.md

Scope completed so far: **Batch 1** only.

## 1. Changes

### Batch 1.1 — Edge proxy limits and OpenAPI exposure (`Caddyfile`)
- **File:** [Caddyfile](file:///media/mahmoud/D/eyad/azbakeya/Caddyfile)
- Added explicit `request_body { max_size ... }` limits (Caddy responds `413 Payload Too Large` when exceeded):
  - `/api/listings/photo-scan` → `max_size 42MB` (just above `ShelfScanEndpoints.MaxRequestBytes`, 5 × 8 MiB + 1 MiB = 41 MiB).
  - `/api/uploads/*` → `max_size 6MB` (above `Storage.MaxUploadBytes` = 5 MiB).
  - `/api/*`, `/health`, `/health/*` → `max_size 2MB` (above legitimate JSON and bulk-import row payloads).
- Explicitly locked down `/openapi` and `/openapi/*` with `respond 404` at the edge. Previously, Caddy did not proxy `/openapi/v1.json` to the API (it fell through to Next.js, which also only rewrites `/api/:path*`), so it was already unreachable via Caddy, and the explicit block prevents accidental exposure if routing changes.

### Batch 1.2 — Gitignore coverage and committed secrets check (`.gitignore`, `infra/`)
- **File:** [.gitignore](file:///media/mahmoud/D/eyad/azbakeya/.gitignore)
- Verified `infra/.gitignore` already ignores `.terraform/`, `*.tfstate`, `*.tfstate.*`, `*.tfstate.backup`, `*.tfplan`, `terraform.tfvars`, `*.auto.tfvars`, `*.tfvars.json`, and `*.pem`.
- Verified root `.gitignore` already ignores `.env`, `.env.*` (except `!.env.example`), `*.pem`, `*.key`, etc., and added Terraform state/secret patterns (`.terraform/`, `*.tfstate`, `*.tfstate.*`, `*.tfstate.backup`, `*.tfplan`, `terraform.tfvars`, `*.auto.tfvars`, `*.tfvars.json`, `!terraform.tfvars.example`) to root `.gitignore` for defense-in-depth outside `infra/`.
- Verified via `git ls-files` and `git log --all --full-history`: **no** `.env` (only `.env.example` templates), **no** `.tfstate`, **no** `.pem`/`.key`, and **no** `.terraform/` directory are tracked or present in git history. Only `infra/.terraform.lock.hcl` is tracked, which is standard for Terraform.

### Batch 1.3 — Cover and ISBN proxy SSRF / input / response hardening
All three routes live in **`azbakeya-frontend`**, not `azbakeya-backend`:
- **Files:**
  - [covers.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/lib/covers.ts)
  - [route.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/covers/[isbn]/route.ts)
  - [route.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/isbn/[isbn]/route.ts)
  - [route.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/covers/search/route.ts) (reviewed; already trims/slices and delegates URL encoding to `covers.ts`)
- **ISBN validation tightened before URL interpolation:**
  - Fixed `isIsbn10` in `covers/[isbn]/route.ts` and `cleanIsbn` in `isbn/[isbn]/route.ts` to require `/^[0-9]{9}[0-9X]$/` for ISBN-10 (previously `X` was accepted in any position, not just the check digit) and `/^[0-9]{13}$/` for ISBN-13.
  - Added defense-in-depth `isValidIsbn` + `encodeURIComponent` in `fromOpenLibraryIsbn` and `fromGoogleBooksIsbn` (`covers.ts`) and `encodeURIComponent` in `fromGoogle` and `fromOpenLibrary` (`isbn/[isbn]/route.ts`).
  - Added `Number.isInteger(doc.cover_i) && doc.cover_i > 0` check before interpolating Open Library cover IDs in `fromOpenLibrarySearch`.
  - Sanitized quotes/newlines from `title`/`author` before building the Google Books `intitle:"..." inauthor:"..."` query (which is then `encodeURIComponent`-encoded).
- **Disabled arbitrary redirects (SSRF protection):**
  - Set `redirect: "manual"` on all outbound `fetch` calls in `covers.ts` and `isbn/[isbn]/route.ts`.
  - JSON API calls (`openlibrary.org`, `www.googleapis.com`) reject all `3xx` responses instead of following them.
  - Cover image fetches (`fetchImage`) validate the initial URL and every redirect target (`MAX_REDIRECTS = 3`) via `isAllowedUpstreamUrl`: `https:` only, no embedded credentials, hostname must match allowlist (`covers.openlibrary.org`, `openlibrary.org`, `www.googleapis.com`, `books.google.com`, `books.googleusercontent.com`, `archive.org`, or `*.archive.org`). Arbitrary hosts and metadata IPs such as `169.254.169.254` are rejected.
- **Timeouts, response size caps, and content-type validation:**
  - Kept explicit `AbortSignal.timeout(...)` on all outbound calls (5s in `covers.ts`, 8s in `isbn/[isbn]/route.ts`).
  - Added streaming `readBodyWithLimit` / `readJsonWithLimit` enforcing `Content-Length` pre-check and byte-count abort mid-stream: **5 MiB** cap for cover images (`MAX_IMAGE_BYTES`), **1 MiB** cap for JSON responses (`MAX_JSON_BYTES`).
  - Validated `Content-Type`: cover images must match raster image types (`image/jpeg`, `image/jpg`, `image/png`, `image/webp`, `image/gif`); JSON calls must be `application/json` or `*+json`.

### Batch 1.4 — `Azbakeya.Worker --run-once` failure exit handling
- **Files:**
  - [WorkerJobs.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/src/Azbakeya.Worker/Jobs/WorkerJobs.cs)
  - [WorkerRunner.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/src/Azbakeya.Worker/WorkerRunner.cs)
  - [Program.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/src/Azbakeya.Worker/Program.cs)
- Added optional `string? Error = null` and computed `bool Succeeded => Error is null` to `JobResult` (backwards-compatible with existing `WorkerJobTests.cs`).
- Updated `WorkerRunner.RunAllOnceAsync` to execute each job through `RunJobAsync`, catching non-cancellation exceptions (including DB errors), logging them with `_logger.LogError`, and recording `Error` so remaining jobs still execute instead of aborting early.
- Updated `Program.cs` `--run-once` branch to wrap execution in `try/catch`, print failures to `stderr`, and return exit code **`1`** when any job fails or an unhandled exception occurs (previously returned `0` on the happy path and crashed with an unhandled exception on failure).

## 2. Could not reproduce or could not fix

- **Runtime validation tools unavailable on this host:** `caddy`, `dotnet`, `npm`/`npx`, `azbakeya-frontend/node_modules`, and Node 22+ (`--experimental-strip-types`) are not installed in this environment (only Node `v18.20.4` is present). As a result, `caddy validate`, `dotnet build`, `Worker --run-once` execution against a bad DB string, `npx tsc --noEmit`, and `npm test` could not be executed locally.

## 3. Deliberately not changed

- **`infra/Caddyfile`:** This file is explicitly documented as unused in the default compose deployment (`compose.prod.yml` uses the root `Caddyfile`). Left untouched to keep Batch 1 strictly scoped.
- **`app.MapOpenApi()` in `azbakeya-backend/src/Azbakeya.Api/Program.cs:347`:** Locked down at the edge in `Caddyfile` (`respond 404`), but left enabled inside the API process because `azbakeya-backend/docs/README.md` documents it as published in both development and production. See Section 7.
- **`Worker.cs` (daemon mode):** Already catches non-cancellation exceptions, logs them with `LogError`, and retries on the next tick.

## 4. Code against docs

- **Location of `/covers/{isbn}` and `/isbn/{isbn}`:** The Batch 1 prompt referred to `azbakeya-backend` for `/covers/{isbn}` and `/isbn/{isbn}`. In this repository, those endpoints are Next.js route handlers in `azbakeya-frontend/src/app/covers/[isbn]/route.ts` and `azbakeya-frontend/src/app/isbn/[isbn]/route.ts`, sharing `azbakeya-frontend/src/lib/covers.ts` with `azbakeya-frontend/src/app/covers/search/route.ts`.
- **OpenAPI production exposure:** `azbakeya-backend/docs/README.md:32` and `azbakeya-backend/README.md:101` state that `/openapi/v1.json` is published in development and production, and `Program.cs:347` calls `app.MapOpenApi()` unconditionally. However, neither `Caddyfile` nor `azbakeya-frontend/next.config.ts` routes `/openapi/*` to the API, so it was not reachable through the public proxy.

## 5. Self-test results

| Check | Result |
| --- | --- |
| `git pull --ff-only` | Passed (`Already up to date.`) |
| `git ls-files` & `git log --all` secret scan (`.env`, `.tfstate`, `.pem`, `.key`, `.terraform/`) | Passed (no matches; only `.env.example` templates and `infra/.terraform.lock.hcl`) |
| `git check-ignore -v` on `.env`, `.env.local`, `infra/.env`, `infra/terraform.tfstate`, `infra/terraform.tfstate.backup`, `infra/key.pem`, `infra/.terraform/`, `test.tfstate`, `test.pem`, `.terraform/` | Passed (all ignored as expected) |
| `git diff --stat` & manual diff review of all 8 modified files | Passed (8 files, +337 / -51 lines) |
| `caddy validate --config Caddyfile --adapter caddyfile` | Not run (`caddy` not installed) |
| `npm test` / `node --experimental-strip-types --test` | Not run (host has Node `v18.20.4`, no `--experimental-strip-types` and no `node_modules`) |
| `npx tsc --noEmit` | Not run (`npx` and `node_modules` not installed) |
| `dotnet build Azbakeya.Worker.csproj` & `--run-once` bad-DB test | Not run (`dotnet` not installed) |

## 6. Commands

```bash
git status && git pull --ff-only
git ls-files | grep -iE '\.env($|\.)|\.tfstate|\.pem$|\.key$|\.terraform'
git log --all --full-history --stat -- '*.tfstate' '*.tfstate.*' '*.pem' '*.key' '.env' 'infra/.terraform/*'
git check-ignore -v .env .env.local infra/.env infra/terraform.tfstate infra/terraform.tfstate.backup infra/key.pem infra/.terraform/ test.tfstate test.pem .terraform/
git diff --stat
```

## 7. Needs a decision from Eyad

1. **OpenAPI in `Program.cs`:** Now that `Caddyfile` explicitly returns `404` for `/openapi` and `/openapi/*`, do you also want `app.MapOpenApi()` in `azbakeya-backend/src/Azbakeya.Api/Program.cs:347` gated behind `if (isDevelopment)` (and update `azbakeya-backend/docs/README.md:32`), or keep it enabled inside the container network for internal checks?
2. **`Caddyfile` body limit for `/api/*`:** Confirm `2MB` for general `/api/*` (including bulk-import JSON rows), `6MB` for `/api/uploads/*`, and `42MB` for `/api/listings/photo-scan` match your expected maximum payloads.
3. **`infra/Caddyfile`:** Confirm whether the unused host-proxy template `infra/Caddyfile` should stay untouched or mirror the root `Caddyfile` OpenAPI block and body limits.


---

# Batch 1 Decisions Closed

1. **OpenAPI gated to Development:** [Program.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/src/Azbakeya.Api/Program.cs) now wraps `app.MapOpenApi()` in `if (isDevelopment)`.
2. **Shelf scan payload limit lowered:** Lowered `ShelfScanService.MaxImageBytes` from `8 MiB` to `5 MiB` (matching `Storage.MaxUploadBytes` in `appsettings.json`), which lowers `ShelfScanEndpoints.MaxRequestBytes` from `41 MiB` to `26 MiB`. Updated `Caddyfile` `/api/listings/photo-scan` limit from `42MB` to `27MB`. Verified `ShelfScanTests.cs` uses `ShelfScanService.MaxImageBytes + 1` dynamically.
3. **`infra/Caddyfile` retained (cannot symlink):** `infra/main.tf:143` renders `infra/Caddyfile` via Terraform `templatefile("${path.module}/Caddyfile", { domain = var.site_domain })`, targeting host `127.0.0.1:3000` (whereas root `Caddyfile` uses `{$SITE_ADDRESS:azbakeya.com}` and compose service names `api:8080`/`frontend:3000`). Synced the `@openapi` `404` block and matching `request_body` limits (`27MB` / `6MB` / `2MB`) into [infra/Caddyfile](file:///media/mahmoud/D/eyad/azbakeya/infra/Caddyfile).

---

# Batch 2 — Backend Authorization, Auth Hardening, Validation & Logging

Branch: `fix/critical-defect-pass`.

## 1. Changes

### Ownership `403` → `404` & Hidden-Listing Oracle Fixes
- **[CatalogEndpoints.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/Modules/Azbakeya.Modules.Catalog/CatalogEndpoints.cs):**
  - `PATCH /api/listings/{id}`, `POST /api/listings/{id}/status`, `POST /api/listings/{id}/photos/presign`, `POST /api/listings/{id}/photos`, `DELETE /api/listings/{id}/photos/{photoId}` now return `404` (was `403`) to a signed-in non-owner.
  - `POST /api/listings/{id}/contact-click` now returns `404` when `listing.Status != ACTIVE`.
- **[EngagementEndpoints.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/Modules/Azbakeya.Modules.Catalog/EngagementEndpoints.cs):**
  - `GET /api/chat/conversations/{id}/messages`, `POST /api/chat/conversations/{id}/messages`, and `POST /api/chat/conversations/{id}/read` now return `404` (was `403`) to a signed-in non-participant.
  - `POST /api/chat/conversations` now returns `404` when `listing.Status != ACTIVE`.
- **[ExchangeEndpoints.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/Modules/Azbakeya.Modules.Exchange/ExchangeEndpoints.cs):**
  - `GET /api/exchange/proposals/{id}` now returns `404` (was `403`) to a signed-in non-participant.
  - `POST /api/exchange/proposals` now returns `404` (was `409`) when `target.Status != ACTIVE`.
  - `POST /api/exchange/proposals/{id}/counter`, `/accept`, `/decline`, `/cancel`, `/complete` pre-check participant membership and return `404` to a signed-in stranger.
- **[AdsEndpoints.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/Modules/Azbakeya.Modules.Ads/AdsEndpoints.cs):**
  - `PATCH /api/ads/campaigns/{id}` and `POST /api/ads/campaigns/{id}/pause` now pre-check campaign ownership and return `404` (was `409`) to a signed-in non-owner.
- **[ContactEndpoints.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/Modules/Azbakeya.Modules.Users/ContactEndpoints.cs):**
  - `GET /api/contact/listings/{id}` now returns `404` when `listing.Status != ACTIVE` so hidden/draft listings cannot leak seller contact info.
- **[MarketplaceApiTests.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/tests/Azbakeya.IntegrationTests/MarketplaceApiTests.cs):** Updated 3 assertions (`PATCH /api/listings/{id}`, `POST /api/listings/{id}/status`, `GET /api/chat/conversations/{id}/messages`) from `403` to `404` to match the hardened ownership contract.

### Missing `Policies.VerifiedEmail` Added
- **[AdsEndpoints.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/Modules/Azbakeya.Modules.Ads/AdsEndpoints.cs):** Added `.RequireAuthorization(Policies.VerifiedEmail)` to `POST /api/ads/campaigns`, `PATCH /api/ads/campaigns/{id}`, `POST /api/ads/campaigns/{id}/activate`, and `POST /api/ads/campaigns/{id}/pause`.
- **[CatalogEndpoints.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/Modules/Azbakeya.Modules.Catalog/CatalogEndpoints.cs):** Added `.RequireAuthorization(Policies.VerifiedEmail)` to `POST /api/catalog/books`.

### Auth, Session, Argon2 & Health Hardening
- **[Argon2PasswordHasher.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/src/Azbakeya.Infrastructure/Security/Argon2PasswordHasher.cs):** Documented parameters (**19 MiB / 19456 KiB, t=2, p=1, 16-byte salt, 32-byte hash**). Bounded `Verify()` against unbounded login/hash work: `MaxPasswordLength = 1024`, `memory` in `[1024, 131072]` KiB, `iterations` in `[1, 16]`, `parallelism` in `[1, 8]`, `salt.Length >= 8`, `expected.Length` in `[16, 128]`.
- **[AuthEndpoints.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/Modules/Azbakeya.Modules.Auth/AuthEndpoints.cs):** `POST /api/auth/logout` now passes `HttpOnly = true`, `Secure = options.SecureCookies`, and `SameSite = SameSiteMode.Lax` when deleting `azb_session`.
- **[Program.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/src/Azbakeya.Api/Program.cs):** Wrapped `/health/ready` DB check in `try/catch` returning `503 { status = "not_ready" }` instead of letting DB exceptions leak as `500`.

### Endpoint Authorization Matrix (all 15 `Modules/*/Endpoints.cs`)

| Route | Auth | `VerifiedEmail` | Ownership / Role | Stranger Result |
| --- | --- | --- | --- | --- |
| `POST /api/auth/register` | anonymous | — | — | — |
| `POST /api/auth/login` | anonymous | — | — | — |
| `POST /api/auth/logout` | anonymous (revokes cookie) | — | session cookie | no-op 204 |
| `GET /api/auth/me` | signed in | — | self | 401 |
| `GET /api/auth/session` | anonymous | — | self or null | 200 `{user:null}` |
| `PUT /api/auth/me/language` | signed in | — | self | 401 |
| `GET /api/auth/csrf` | anonymous | — | — | — |
| `POST /api/auth/email/verify/request` | signed in | — | self | 401 |
| `POST /api/auth/email/verify/confirm` | anonymous (token) | — | single-use token | 400 |
| `POST /api/auth/password/forgot` | anonymous | — | — | always 202 |
| `POST /api/auth/password/reset` | anonymous (token) | — | single-use token | 400 |
| `GET /api/auth/google/start` | anonymous | — | OAuth state cookie | — |
| `GET /api/auth/google/callback` | anonymous | — | OAuth state cookie + DB | redirect failed |
| `GET /api/locations/*` | anonymous | — | — | — |
| `GET /api/users/{id}/public` | anonymous | — | public fields only | — |
| `POST/DELETE /api/users/{id}/block` | signed in | — | self blocker | 401 |
| `GET /api/users/me/blocks`, `/export`, `PATCH/DELETE /api/users/me` | signed in | — | self | 401 |
| `GET/POST /api/users/me/onboarding`, `POST .../skip` | signed in | — | self | 401 |
| `GET /api/bookstores/{userId}` | anonymous | — | public fields (no phone) | — |
| `GET/PUT /api/bookstores/me`, `GET/POST/PATCH/DELETE /api/bookstores/me/branches*` | signed in | — | owner + `BOOKSTORE` role on writes | 404 on branch ID |
| `GET /api/contact/listings/{id}`, `/sellers/{id}` | signed in | **Yes** (anti-scraping PII; see Note) | active listing / active seller | 404 if missing/inactive |
| `GET /api/genres`, `GET /api/catalog/books` | anonymous | — | — | — |
| `POST /api/catalog/books` | signed in | **Yes** (added) | — | 401/403 |
| `GET /api/listings`, `GET /api/listings/genre-counts` | anonymous | — | active only | — |
| `GET /api/listings/mine`, `/mine/numbers` | signed in | — | self | 401 |
| `GET /api/listings/{id}` | anonymous | — | active, or owner/ADMIN | 404 |
| `POST /api/listings` | signed in | **Yes** | `CanSell` | 401/403 |
| `PATCH /api/listings/{id}`, `POST .../status`, `POST .../photos/presign`, `POST .../photos`, `DELETE .../photos/{photoId}` | signed in | **Yes** | owner | **404** (fixed) |
| `POST /api/listings/{id}/contact-click` | signed in | — | active listing, not self | **404** if inactive |
| `GET /api/listings/bulk/template`, `POST .../preview`, `POST .../commit` | signed in | **Yes** | `CanSell` | 401/403 |
| `POST /api/listings/photo-scan` | signed in | **Yes** | `CanSell` | 401/403 |
| `GET /api/favorites` | signed in | — | self | 401 |
| `PUT/DELETE /api/favorites/{listingId}` | signed in | **Yes** | self | 404 |
| `GET /api/chat/conversations`, `GET /api/chat/unread` | signed in | — | participant | 401 |
| `POST /api/chat/conversations` | signed in | **Yes** | active listing, not self/blocked | **404** if inactive |
| `GET /api/chat/conversations/{id}/messages` | signed in | — | participant | **404** (fixed) |
| `POST /api/chat/conversations/{id}/messages` | signed in | **Yes** | participant, not blocked | **404** (fixed) |
| `POST /api/chat/conversations/{id}/read` | signed in | — | participant | **404** (fixed) |
| `GET /api/exchange/proposals` | signed in | — | participant | 401 |
| `GET /api/exchange/proposals/{id}` | signed in | — | participant | **404** (fixed) |
| `POST /api/exchange/proposals` | signed in | **Yes** | active target, owned offers | **404** if target inactive |
| `POST /api/exchange/proposals/{id}/counter` | signed in | **Yes** | participant; receiver only | **404** stranger / 403 proposer |
| `POST /api/exchange/proposals/{id}/accept`, `/decline`, `/cancel`, `/complete` | signed in | **Yes** | participant | **404** stranger |
| `GET /api/notifications`, `POST .../{id}/read`, `/read-all`, `GET/PUT .../preferences`, `POST/DELETE .../push-tokens*` | signed in | — | self | 404 on ID/token |
| `GET /api/plans`, `GET /api/ads/placement` | anonymous | — | — | — |
| `POST /api/ads/events` | signed in | — | paid active campaign | 404/409 |
| `GET /api/ads/campaigns` | signed in | — | self | 401 |
| `POST /api/ads/campaigns` | signed in | **Yes** (added) | `BOOKSTORE` + own listing | 401/403 |
| `PATCH /api/ads/campaigns/{id}`, `POST .../activate`, `POST .../pause` | signed in | **Yes** (added) | owner | **404** (fixed) |
| `POST /api/moderation/reports` | signed in | **Yes** | not self | 404 |
| All `/api/moderation/admin/*` | signed in | — | `Admin` policy | 403 |

### CSRF Exemption Audit (`SecurityMiddleware.cs`)
Exempted from `X-CSRF-Token` double-submit on unsafe `/api/*` methods:
- `/api/auth/login`, `/api/auth/register`, `/api/auth/csrf` (pre-session bootstrap).
- `/api/auth/google/start`, `/api/auth/google/callback` (GET navigations protected by single-use DB `state` + HttpOnly `azb_oauth_state` cookie).
- `/api/dev/uploads/*` (Development only, one-time upload token).
- `/api/uploads/*` (production photo PUT, one-time upload token, no session authority).

### Verified Auth, Token, SQL, Validation & Logging Checks
- **Cookies:** `azb_session` is `HttpOnly`, `Secure` (prod), `SameSite=Lax`; logout now deletes with matching flags.
- **Session lifecycle:** Login creates a fresh random token (rotation); logout revokes server-side; password reset calls `RevokeAllForUserAsync`.
- **Email/reset tokens (`EmailTokenRepository.cs`):** Single-use (`UPDATE ... WHERE consumed_at IS NULL AND expires_at > @now RETURNING user_id`), expiring, account-bound (`user_id` + `purpose`), and issuing a new link consumes all prior unconsumed links for that user/purpose.
- **Mass assignment:** Request DTOs (`CreateListingRequest`, `UpdateListingRequest`, `ProfileUpdateRequest`, `CreateCampaignRequest`, `UpdateCampaignRequest`) do not expose seller ID, verified flag, role, `email_verified_at`, view counters, or ad spend; `CreateListing` forces `Status = DRAFT`.
- **SQL safety:** All queries in `src/Azbakeya.Infrastructure/Database/` use Dapper parameters and constant column lists; `CatalogEndpoints.TryParseQuery` enforces `MaxPageSize = 60`, strict `sort` allowlist (`newest`, `price_asc`, `price_desc`), and rejects invalid filters.
- **Logging:** No passwords, reset tokens, phones, or email bodies are logged in production code (note: `ConsoleEmailSender.cs` only logs message bodies in Development, and `DevelopmentSeeder.cs` is Dev-only CLI).

## 2. Needs a decision from Eyad (Batch 2)

1. **`ContactEndpoints` (`GET /api/contact/listings/{id}`, `/sellers/{id}`):** Deliberately requires `Policies.VerifiedEmail` on two READ endpoints to prevent scraping seller phone/WhatsApp/Facebook numbers. Confirm keeping `VerifiedEmail` here as an intentional exception to "no read requires it".
2. **`/health` and `/health/report`:** `/health` returns `commit` SHA; `/health/report` returns `database`, `last15`, `lastHour`, `lastAt`, and `uptimeSeconds` publicly via Caddy. Confirm whether `/health/report` should be restricted to internal/watchdog access instead of exposed on the public edge.
3. **`POST /api/ads/events` and `POST /api/chat/conversations/{id}/read`:** Left on `RequireAuthorization()` (not `VerifiedEmail`) so existing unverified viewers/recipients aren't blocked from reading/dismissing messages or viewing ads; confirm if you want `VerifiedEmail` on either.
4. **Bookstore profile/branch writes (`PUT /api/bookstores/me`, `/me/branches*`):** Left on `RequireAuthorization()` + `BOOKSTORE` role check; confirm if `VerifiedEmail` should also be required.

## 3. Self-test results (Docker)

| Check | Result |
| --- | --- |
| `caddy:2-alpine`: `caddy fmt --overwrite` + `caddy validate` on `Caddyfile` | Passed (`Valid configuration`) |
| `mcr.microsoft.com/dotnet/sdk:10.0`: `dotnet test tests/Azbakeya.UnitTests/Azbakeya.UnitTests.csproj` | **Passed: 304, Failed: 0, Skipped: 0** (1 s) |
| `mcr.microsoft.com/dotnet/sdk:10.0`: `dotnet build src/Azbakeya.Worker/Azbakeya.Worker.csproj` | **Succeeded (0 warnings, 0 errors)** |
| `mcr.microsoft.com/dotnet/sdk:10.0`: `dotnet build src/Azbakeya.Api/Azbakeya.Api.csproj` | **Succeeded (0 warnings, 0 errors)** |
| `Azbakeya.Worker --run-once` against unreachable DB (`127.0.0.1:1`) | Passed: logged all 6 DB job failures to `stderr`, still executed `cleanup-uploads`, exited **`WORKER_EXIT=1`** |
| `Azbakeya.IntegrationTests` | Not run (no Postgres container running locally) |


---

# Batch 2 Decisions Closed

1. **`ContactEndpoints` reads:** Kept `Policies.VerifiedEmail` (intentional anti-scraping PII protection).
2. **`/health/report` locked down:** Blocked `/health/report` and `/health/report/*` with `respond 404` in both [Caddyfile](file:///media/mahmoud/D/eyad/azbakeya/Caddyfile) and [infra/Caddyfile](file:///media/mahmoud/D/eyad/azbakeya/infra/Caddyfile). Only `/health` and `/health/ready` remain public.
3. **`POST /api/ads/events`:** Left on `RequireAuthorization()` without `VerifiedEmail`.
4. **`POST /api/chat/conversations/{id}/read`:** Left on `RequireAuthorization()` without `VerifiedEmail` (participant ownership check already returns `404` to strangers).
5. **Bookstore profile/branch writes:** Added `.RequireAuthorization(Policies.VerifiedEmail)` to `PUT /api/bookstores/me`, `POST /api/bookstores/me/branches`, `PATCH /api/bookstores/me/branches/{id}`, and `DELETE /api/bookstores/me/branches/{id}` in [BookstoreEndpoints.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/Modules/Azbakeya.Modules.Users/BookstoreEndpoints.cs).

---

# Batch 3 — Worker, Networking, Uploads, Docker, CI/CD & Full Verification

Branch: `fix/critical-defect-pass`.

## 1. Changes

- **[Caddyfile](file:///media/mahmoud/D/eyad/azbakeya/Caddyfile) & [infra/Caddyfile](file:///media/mahmoud/D/eyad/azbakeya/infra/Caddyfile):** Merged `/health/report` and `/health/report/*` into the `@internal` `respond 404` block alongside `/openapi` and `/openapi/*`.
- **[BookstoreEndpoints.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/Modules/Azbakeya.Modules.Users/BookstoreEndpoints.cs):** Added `Policies.VerifiedEmail` to all 4 bookstore write endpoints.
- **[UploadEndpoints.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/src/Azbakeya.Api/Endpoints/UploadEndpoints.cs):** Added defense-in-depth `Content-Disposition: attachment` if a stored object's `Content-Type` is not an allowed raster image (`image/jpeg`, `image/jpg`, `image/png`, `image/webp`). Presign already blocks SVG/HTML and GET already sets `X-Content-Type-Options: nosniff`.
- **[Program.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/src/Azbakeya.Api/Program.cs):** Set explicit `15s` `HttpClient.Timeout` for `GoogleOAuthClient` (previously 100s default).
- **[R2ObjectStorage.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/src/Azbakeya.Infrastructure/Storage/R2ObjectStorage.cs):** Set explicit `30s` `Timeout` on `AmazonS3Config` (previously 100s default).
- **[VerifiedEmailApiTests.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/tests/Azbakeya.IntegrationTests/VerifiedEmailApiTests.cs):** Fixed `An_Unconfirmed_Address_Cannot_Open_A_Conversation_With_A_Seller` to publish the listing (`ListingPublish.PublishAsync`) before attempting to open a conversation, matching the hardened `listing.Status == ACTIVE` requirement.

## 2. Audit Findings

### Worker & Outbox (`Azbakeya.Worker`)
- **`process-outbox`:** Uses `FOR UPDATE SKIP LOCKED` and marks processed rows `processed_at = now()` inside a transaction — no loop/pending-forever risk. **Documented gap:** push/email delivery handlers are deliberately unimplemented (no push provider is integrated; email sends happen inline), so unhandled event types are marked processed with a note (`"{unhandled} event(s) have no delivery handler yet"`). Retry/backoff/dead-letter columns should be added on `core.outbox_events` when real async handlers are introduced.
- **`cleanup-uploads`:** Skips objects newer than 24h (`item.LastModified > cutoff`), deletes objects under `listings/` not referenced in `catalog.listing_photos` (so unconfirmed presigned uploads >24h are cleaned up).
- **Idempotency / concurrency:** `expire-listings`, `expire-proposals`, `rollup-ad-stats` (`on conflict do update`), `ensure-ad-partitions`, and `housekeeping` are all safe to re-run and safe under concurrent workers.

### Networking, Cookies, Uploads & Outbound Timeouts
- **CORS (`Program.cs:158`):** Exact `WithOrigins(allowedOrigins)` with `AllowCredentials()`. No wildcard, no reflected `Origin`.
- **`X-Forwarded-Proto` & `Proxy:KnownProxies`:** Caddy pinned to `172.28.0.254` in `compose.prod.yml`, matching `Proxy__KnownProxies__0: ${PROXY_KNOWN_PROXIES:-172.28.0.254}` with `ForwardLimit = 1`.
- **Outbound timeouts:** Open Library / Google Books (`5s` / `8s` in frontend), SMTP (`TimeoutSeconds = 30`, min `5s`), Vision (`TimeoutSeconds = 60`), Google OAuth (`15s`, tightened), R2/S3 (`30s`, tightened).

### Cloud, Docker, CI/CD & Backup Tag
- **Dockerfiles:** Neither [azbakeya-backend/Dockerfile](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/Dockerfile) nor [azbakeya-frontend/Dockerfile](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/Dockerfile) has `ARG`/`COPY` of `.env` or secrets in layers. All runtime images run as non-root (`USER $APP_UID` for `api`/`worker`, `USER node` for `frontend`).
- **[compose.prod.yml](file:///media/mahmoud/D/eyad/azbakeya/compose.prod.yml):** `postgres` has no published port; all 5 services use `restart: unless-stopped`; healthchecks on `postgres`, `api`, `frontend`; `json-file` log driver capped at `max-size: "10m"`, `max-file: "5"`.
- **[.github/workflows/ci.yml](file:///media/mahmoud/D/eyad/azbakeya/.github/workflows/ci.yml) & `deploy/`:** `publish` depends on `[frontend, backend, docker, production]` and runs only on `push` to `main`; `deploy` depends on `publish` and runs only on `main` with `cancel-in-progress: false`. Both [deploy-remote.sh](file:///media/mahmoud/D/eyad/azbakeya/deploy/deploy-remote.sh) and [rollback.sh](file:///media/mahmoud/D/eyad/azbakeya/deploy/rollback.sh) fail closed (`exit 1`) on health-check failure. *(Note: `ci.yml` uses long-lived `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` secrets; future hardening option is GitHub OIDC role assumption.)*
- **Backup tag `db-backup-20261223T084337Z`:** Lightweight git tag pointing at commit `565c2a0c7cb866ec08fc1872e95ded764daee29b` ("A notification shows the Arabic the API wrote with it, not the English"). No DB dump file is committed inside the tag itself. (Remote GitHub Release assets, if any, cannot be inspected offline without `gh`/API access.)

## 3. Self-test results (Docker)

| Check | Result |
| --- | --- |
| `caddy:2-alpine`: `caddy validate` on root `Caddyfile` | Passed (`Valid configuration`) |
| `caddy:2-alpine`: `caddy validate` on `infra/Caddyfile` (`${domain}` → `azbakeya.com`) | Passed (`Valid configuration`) |
| `dotnet build Azbakeya.slnx -c Debug` | **Succeeded (0 warnings, 0 errors)** |
| `Azbakeya.Api --migrate` against ephemeral `postgres:16-alpine` | **Succeeded (`executed=19 error=(null)`)** |
| `Azbakeya.UnitTests` | **Passed: 304, Failed: 0, Skipped: 0** (1 s) |
| `Azbakeya.IntegrationTests` (full run against `postgres:16-alpine`) | Passed: **110**, Failed: **1** (`VerifiedEmailApiTests.An_Unconfirmed_Address_Cannot_Open_A_Conversation_With_A_Seller`, old test did not publish `DRAFT` listing) |
| `VerifiedEmailApiTests` (after test fix, against ephemeral `postgres:16-alpine`) | **Passed: 5, Failed: 0, Skipped: 0** (3 s) |
| Ephemeral `azb-pg-test` container & `azb-test-net` network cleanup | Completed |


---

# Batch 3 Follow-Up & Batch 4 — Database, Migrations, Worker & Performance

## 1. Fixes Applied

- **Batch 3 follow-up — explicit `SKIPPED` outbox state:**
  - [020_constraints_and_outbox_status.sql](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/database/migrations/020_constraints_and_outbox_status.sql): Added `status` (`PENDING` | `PROCESSED` | `SKIPPED`, default `PENDING`), `skipped_at timestamptz`, and optional `idempotency_key text` with unique partial index `outbox_events_idempotency_key_uq` on `core.outbox_events`. Updated `core.run_housekeeping()` to prune `SKIPPED` rows older than 7 days alongside `PROCESSED` rows.
  - [WorkerJobs.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/src/Azbakeya.Worker/Jobs/WorkerJobs.cs): Updated `ProcessOutboxAsync` to mark handled events `status = 'PROCESSED', processed_at = now()` and unimplemented push/email events `status = 'SKIPPED', skipped_at = now()` (leaving `processed_at` **NULL**), log a warning with the skipped count and event types, and expose `int Skipped = 0` on `JobResult`.
  - [WorkerRunner.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/src/Azbakeya.Worker/WorkerRunner.cs): Included `skipped {Skipped}` in the job summary log line.
  - [WorkerJobTests.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/tests/Azbakeya.IntegrationTests/WorkerJobTests.cs): Replaced `Outbox_Drains_And_Stays_Empty` with `Outbox_Drains_Handled_And_Marks_Unhandled_As_Skipped`, verifying `status = 'SKIPPED'` + `processed_at IS NULL` + `skipped_at IS NOT NULL` for unimplemented push events, `status = 'PROCESSED'` + `processed_at IS NOT NULL` for handled events, `Skipped >= 1`, and re-run idempotence.
- **Batch 4 — DB constraints ([020_constraints_and_outbox_status.sql](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/database/migrations/020_constraints_and_outbox_status.sql)):**
  - `ads.plans`: `plans_price_non_negative` (`price_egp >= 0`).
  - `ads.campaigns`: `campaigns_spent_non_negative` (`spent_egp >= 0`).
  - `ads.subscriptions`: `subscriptions_dates` (`ends_at > starts_at`).
  - `ads.campaign_daily_stats`: `campaign_daily_stats_non_negative` (`impressions >= 0 and clicks >= 0`).
  - `catalog.listing_daily_views`: `listing_daily_views_non_negative` (`views >= 0`).
  - `catalog.listing_photos`: `listing_photos_sort_order_non_negative` (`sort_order >= 0`) and unique index `listing_photos_listing_url_uq (listing_id, image_url)` (with dedupe before index creation).
  - `catalog.bulk_import_jobs`: `bulk_import_jobs_counts_non_negative` (`total_rows`, `imported_count`, `failed_count`, `row_count >= 0`) and `bulk_import_jobs_account_type_check` (`INDIVIDUAL` | `BOOKSTORE` | `ADMIN` | NULL).
  - `chat.conversations`: `conversations_unread_non_negative` (`buyer_unread >= 0 and seller_unread >= 0`).
  - *(Already present in `001`–`019` and confirmed intact: `catalog.favorites` PK `(user_id, listing_id)`, `notifications.push_tokens` unique `device_token`, `catalog.listings.price_egp >= 0`, composite FKs `listings_district_gov_fk` and `listings_seller_fk`, `branch_id` FK, `messages_exchange_proposal_fk`, and status checks across all domain tables.)*
  - *(Intentionally omitted: `expires_at > created_at` on `catalog.listings`, `exchange.proposals`, `auth.user_sessions`, `auth.email_tokens`, and `auth.oauth_states`, because expiry tests legitimately backdate `expires_at`.)*
- **Batch 4 — Connection hold during outbound I/O:**
  - [WorkerJobs.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/src/Azbakeya.Worker/Jobs/WorkerJobs.cs): Scoped `using (var db = await _factory.OpenAsync(ct))` in `CleanupOrphanedUploadsAsync` so the PostgreSQL connection is disposed **before** the loop calling `_storage.DeleteAsync(...)` over R2/S3.

## 2. Audit Findings

### Transaction Atomicity
- **Exchange accept (`ExchangeRepository.AcceptAsync`):** Single transaction with `FOR UPDATE` locks on proposal, target listing, and ordered offered listings, plus rollback on unique violation.
- **Bulk import (`ListingRepository.CreateManyAsync`):** Single transaction wrapping all row inserts (all-or-nothing).
- **Account deletion (`ModerationRepository.DeleteUserAsync`):** Single transaction setting `deleted_at = now()`, `account_status = 'BANNED'`, and writing `moderation.actions`.
- **Listing delete / edit (`ModerationRepository.DeleteListingAsync` / `EditListingAsync`):** Single transaction with audit row.
- **Publish / remove / republish (`ListingRepository.SetStatusAsync`):** Single atomic `UPDATE ... WHERE id = @id AND seller_id = @sellerId`.
- **Plan grant (`BookstoreRepository.GrantPlanAsync`):** Two statements (`UPDATE` + `INSERT`) sent in one command (implicit transaction in Npgsql).

### N+1 Query Check
- **Listing list (`GET /api/listings`) / browse grid / `/mine`:** No N+1 loop — single count query + single page SELECT (with 2 indexed scalar subqueries + 1 `EXISTS` per returned row).
- **Seller profile:** Single SELECT.
- **Conversation list (`GET /api/chat/conversations`):** Single JOIN query across `chat.conversations`, `catalog.listings`, and `auth.users`.
- **Minor N+1 loops noted outside critical browse path (not refactored in Batch 4):**
  - `ExchangeEndpoints.cs:33` (`GET /api/exchange/proposals`): loops up to 100 proposals calling `ToResponseAsync` (extra query per proposal for offered listing IDs).
  - `UsersEndpoints.cs:92` (`GET /api/users/me/blocks`): loops over `BlockedIdsAsync` calling `FindPublicProfileAsync` per blocked user.

### `schemaversions`, `AutoMigrate=false`, and Pooling
- **`schemaversions` vs files:** Exactly **20** rows matching all **20** files (`001_initial_schema.sql` through `020_constraints_and_outbox_status.sql`).
- **`AutoMigrate=false` fail-closed:** Default in `appsettings.json` is `false`. `--migrate` exits `1` on failure; `AutoMigrate=true` throws `InvalidOperationException` on failure.
- **Pooling:** Explicit `Maximum Pool Size=20;Timeout=15;Command Timeout=30` (API) and `Maximum Pool Size=10;Timeout=15;Command Timeout=60` (Worker) in both `appsettings.json` and `compose.prod.yml`.

## 3. Docker Verification Results

| Check | Result |
| --- | --- |
| `dotnet build Azbakeya.slnx -c Debug` | **Succeeded (0 warnings, 0 errors)** |
| `Azbakeya.Api --migrate` (empty UTF-8 `postgres:16-alpine`, `C.UTF-8`) | **Succeeded (`executed=20 error=(null)`)** |
| `schemaversions` count vs migration files | **20 / 20 exact match** |
| New constraints in `pg_constraint` | **10 / 10 present** |
| `Azbakeya.UnitTests` | **Passed: 304, Failed: 0, Skipped: 0** (1 s) |
| `Azbakeya.IntegrationTests` | **Passed: 111, Failed: 0, Skipped: 0** (55 s) |
| Arabic `normalize_ar` + `to_prefix_tsquery` | `ثُلاثيَّةُ الْقَاهِرَة — أَوْلَادُ حَارَتِنَا` → `ثلاثيه القاهره — اولاد حارتنا`; `'أولاد حار'` → `'اولاد':* & 'حار':*` |
| Arabic prefix/diacritics search hits | `'اولاد حار'` matched `أَوْلَادُ حَارَتِنَا` & `أولاد حارتنا` (2 rows); `'ثلاثيه القاه'` matched `ثُلاثيَّة القاهرة - بين القصرين` (1 row); `'نجيب'` matched 2,351 rows |
| `EXPLAIN (ANALYZE, BUFFERS)` — Browse latest (5k seeded) | `Index Scan using listings_active_latest_idx` — **0.105 ms**, 15 shared hit |
| `EXPLAIN (ANALYZE, BUFFERS)` — Gov + genre filter (5k seeded) | `Index Scan using listings_active_latest_idx` — **0.218 ms**, 34 shared hit |
| `EXPLAIN (ANALYZE, BUFFERS)` — Arabic FTS prefix search (5k seeded) | `Bitmap Index Scan on listings_search_gin` → `Bitmap Heap Scan` — **3.205 ms**, 128 shared hit |
| Ephemeral `azb-b4-pg` container & `azb-b4-net` network cleanup | Completed |


---

# Batch 5 — Discoverability, Raw HTML SEO, 23 Dec Live Defects & Auth Enumeration

## 1. Locked Product Decisions Audit

| # | Decision | Status / Evidence |
| --- | --- | --- |
| 1 | Arabic default at `/`, English behind language control | **Flagged (not altered):** `/` currently serves English (`src/app/page.tsx`) and `/ar` serves Arabic (`src/app/ar/page.tsx`). Moving root routing to Arabic would break existing paths/tests without an explicit cutover plan; `x-default` points to `/ar` on every bilingual page and sitemap entry. |
| 2 | Mobile language control is a single character outside menu (`44px` tap target) | **Fixed** in [SiteNav.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/SiteNav.tsx): added `size-11` (`44×44px`) single-character toggle (`ع` / `E`) at the far edge of the header outside the drawer (`sm:hidden`). |
| 3 | Mobile merged menu (no duplicates, no header controls, notifications belong to bell) | **Updated** in [SiteNav.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/SiteNav.tsx): removed `notifications` (owned by bell) and the language row (moved outside menu) from the mobile drawer. Account dropdown remains desktop/header-level; further full merge into the profile avatar can be done in a follow-up UI pass. |
| 4 | Listing delete stays a soft remove | **Verified intact:** `ModerationRepository.DeleteListingAsync` sets `deleted_at = now()`. No hard delete introduced. |
| 5 | `og:image` is catalogue cover (Open Library) first; seller photo fallback only | **Implemented** in [og/route.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/books/%5Bid%5D/og/route.ts): fetches Open Library cover by ISBN first, falls back to seller photo only when absent, converts WebP/PNG/JPEG via `sharp` to 1200×630 JPEG (`<290 KB`). |

## 2. Discoverability & Raw HTML SEO (§9)

- **[robots.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/robots.ts):** Serves `/robots.txt`, allows public crawling, declares explicit AI crawler policy (`GPTBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`), points to `https://azbakeya.com/sitemap.xml`, and keeps `/admin` and private `/api/*` out of `Disallow` so `noindex` is visible. Added `robots: { index: false, follow: false }` to [admin/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/admin/page.tsx).
- **[llms.txt/route.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/llms.txt/route.ts):** Serves `/llms.txt` (`text/plain; charset=utf-8`) covering what Azbakeya is, what a listing is, where listings live, how to read a book page, and what is not for sale. Excluded from middleware matcher in [middleware.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/middleware.ts).
- **[seo.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/lib/seo.ts):** Shared helpers for canonical + `hreflang` (`ar`, `en`, `x-default` → Arabic), `openGraph.locale` / `alternateLocale`, faceted browse crawl rules, generated book meta description, and JSON-LD builders (`WebSite` + `SearchAction`, `Book`/`Offer`, `BreadcrumbList`).
  - **Faceted browse crawl rules (`browseMetadataPolicy`):**
    - Unfiltered `/browse` (`/ar/browse`), single `?genre=...`, or single `?governorate=...`: `index, follow`, canonical to that clean URL.
    - Non-content modifiers (`sort`, `page`, `listingType`, `sellerType`, `language`) without low-value facets: `index, follow`, canonical to unfiltered `/browse` (`/ar/browse`).
    - Search query (`q`), price range (`min`/`max`), `condition`, `district`, or multi-facet (`genre` + `governorate`): `noindex, follow`, canonical to unfiltered `/browse` (`/ar/browse`).
- **[sitemap.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/sitemap.ts):** Cached (`revalidate = 3600`). Includes bilingual home/browse/static routes, genre pages (both locales), and published (`ACTIVE`) listings from the API. Removed (soft-deleted), expired, sold, and draft listings are excluded by the API query (`status = 'ACTIVE' AND deleted_at IS NULL`) and leave the sitemap on the next hourly revalidation.
- **[JsonLd.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/JsonLd.tsx):** Escapes `<` as `\u003c`. Wired on [page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/page.tsx), [ar/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/ar/page.tsx), [books/[id]/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/books/%5Bid%5D/page.tsx), and [sellers/[id]/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/sellers/%5Bid%5D/page.tsx). `buildBookJsonLd` returns `null` when required fields (`title`, `author`, `id`) are missing.
- **No-JS raw HTML check:** Verified by code inspection that `/`, `/browse`, `/books/[id]`, `/browse?genre=...`, and `/sellers/[id]` are all server-rendered (`async` Server Components) containing title, price, condition, seller name, and contact affordance (sign-in link to contact when anonymous).

## 3. 23 Dec Live Defects (§10)

| # | Defect | Status / Fix |
| --- | --- | --- |
| 1 | Book page meta description used seller's raw note | **Reproduced & fixed:** [books/[id]/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/books/%5Bid%5D/page.tsx) now uses `buildBookMetaDescription` (title, author, condition, price only). |
| 2 | Contact dialog order | **Reproduced & fixed:** [ListingActions.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/ListingActions.tsx) now renders WhatsApp first, in-site message second, Facebook third. |
| 3 | WhatsApp opener locale / Arabic grammar | **Reproduced & fixed:** [contact.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/lib/contact.ts) accepts `locale` and formats Arabic cleanly (`مرحباً، أود التواصل مع <name> بخصوص إعلان كتاب «<title>»...`). |
| 4 | Unified cover display rule | **Verified:** `BookCover.tsx` (`coverSources`) uses `coverUrl` first, then `/covers/{isbn}`, then `/covers/search`. `BookGallery.tsx` renders uploaded photos first when present. |
| 5 | English Notifications count rendered in Arabic | **Reproduced & fixed:** [NotificationsClient.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/NotificationsClient.tsx) now renders `"1 unread notification"` / `"{n} unread notifications"` when `locale === "en"`. |
| 6 | Signed-in header flash before hydration | **Reproduced & fixed:** [layout.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/layout.tsx) checks `cookies().has("azb_session")` on the server and passes `initialHasSession` to [session.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/session.tsx); [SiteNav.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/SiteNav.tsx) suppresses `SIGN IN / SIGN UP` until hydration finishes. |
| 7 | 360×800 book page above-the-fold | **Fixed:** [BookGallery.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/BookGallery.tsx) caps mobile cover height at `240px` (`sm:min-h-[480px]` on larger screens) and [books/[id]/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/books/%5Bid%5D/page.tsx) tightens spread top margin (`mt-4 sm:mt-8`). |
| 8 | Sticky header anchor offset | **Fixed:** [globals.css](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/globals.css) adds `scroll-padding-top: 96px` on `html` and `scroll-margin-top: 96px` on `[id]`. |
| 9 | Sell form silently preselected Fiction | **Reproduced & fixed:** [SellForm.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/SellForm.tsx) defaults `genre` to `""`, adds a `"Choose a genre…"` / `"اختر التصنيف…"` option, and refuses submit with a field error until a genre is chosen (no silent fallback to `genres[0]`). |
| 10 | Interactive targets >= 44px | **Fixed:** [FooterBody.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/FooterBody.tsx) links changed from `min-h-9` (36px) to `min-h-11` (44px); mobile language toggle is `size-11` (44px). |
| 11 | Registration phone/email existence leak | **Reproduced & fixed:** [AuthService.cs](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-backend/Modules/Azbakeya.Modules.Auth/AuthService.cs) now returns the same generic `409 Conflict` message (`account` error key) for both duplicate email and duplicate phone. Password reset (`EmailAuthService.RequestPasswordResetAsync`) already returned a constant `202`. |
| 12 | QA accounts & removed listings | **Needs decision from Eyad (Section 7):** Do not delete production rows automatically; confirm whether to keep or clean up the two QA accounts and removed listings. |

## 4. Needs a Decision from Eyad (Batch 5)

- **Root `/` locale cutover:** `/` currently serves English and `/ar` serves Arabic. Confirm if/when you want a full root cutover so Arabic renders at `/` directly.
- **QA accounts / removed listings (Defect #12):** Confirm which QA accounts and soft-removed listings should be retained or archived; none were deleted.

## 5. Verification Results (Docker)

| Check | Result |
| --- | --- |
| `node:22-alpine`: `npx next typegen` | **Passed** |
| `node:22-alpine`: `npx tsc --noEmit` | **Passed (0 errors)** |
| `node:22-alpine`: `npm run lint` | **Passed (0 errors, 15 pre-existing warnings)** |
| `node:22-alpine`: `npm run test` | **Passed** |
| `node:22-alpine`: `npm run build` | **Succeeded** (`/robots.txt`, `/llms.txt`, `/sitemap.xml`, `/books/[id]/og` generated) |
| `node:22-alpine`: JSON-LD & SEO policy validator | **PASSED** (`WebSite`, `BreadcrumbList`, `Book`/`Offer`, missing-field skip, faceted rules) |
| `dotnet/sdk:10.0`: `dotnet build Azbakeya.slnx -c Debug` | **Succeeded (0 warnings, 0 errors)** |
| `dotnet/sdk:10.0`: `Azbakeya.Api --migrate` | **Succeeded (`executed=20 error=(null)`)** |
| `dotnet/sdk:10.0`: `Azbakeya.UnitTests` | **Passed: 304, Failed: 0, Skipped: 0** |
| `dotnet/sdk:10.0`: `AuthApiTests` | **Passed: 12, Failed: 0, Skipped: 0** |
| Ephemeral `azb-b5-pg` container & `azb-b5-net` network cleanup | Completed |


---

# Batch 5b — Root Locale Cutover (Arabic at `/`, English at `/en`) & Defect #4 Check

## 1. Changes (Section 1)

- **Root locale cutover (`/` Arabic default, `/en` English):**
  - [locales.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/lib/i18n/locales.ts): Flipped `LOCALE_PREFIX` to `{ ar: "", en: "/en" }`, normalized `TRANSLATED_ROUTES` / `TRANSLATED_PREFIXES` to bare paths, and updated `hrefFor`, `hasTranslation`, `otherLocalePath`, `pathWithoutLocale`, and `browseBase`.
  - [use-locale.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/lib/i18n/use-locale.ts): Updated `useLocale()` to return `"en"` only for `/en` and `/en/*`, defaulting to `"ar"` at `/` and bare routes.
  - [middleware.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/middleware.ts):
    - Added **301 permanent redirects** from `/ar` → `/` and `/ar/:path*` → `/:path*` (preserving query strings) so indexed Arabic URLs retain SEO equity.
    - Added **301 permanent redirect** from `/en/admin*` → `/admin`.
    - Rewrites `/en` and `/en/*` internally to the English bare route tree (`x-locale: "en"`).
    - Rewrites translated bare paths (`/`, `/browse`, `/books/[id]`, `/sellers/[id]`, etc.) internally to `/ar*` (`x-locale: "ar"`).
    - Excluded `/api/*`, `/isbn/*`, `/healthz`, `/llms.txt`, and `/books/*/og` from middleware rewriting.
  - Removed obsolete [src/app/en/[[...path]]/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/en/%5B%5B...path%5D%5D/page.tsx) redirect.
  - [layout.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/layout.tsx): Reads `x-locale` / `/en` path so `<html>` sets `lang="ar" dir="rtl"` at `/` and `lang="en" dir="ltr"` at `/en/*`.
  - Updated [SiteNav.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/SiteNav.tsx) (mobile single-char toggle + desktop switch), [ArabicHome.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/ArabicHome.tsx), [BookRow.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/BookRow.tsx), [Catalogue.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/Catalogue.tsx), [FavoritesClient.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/FavoritesClient.tsx), [NotificationsClient.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/NotificationsClient.tsx), and internal links/metadata across `src/app/ar/**/*.tsx` to use bare Arabic paths.
- **SEO, Sitemap, Robots, `llms.txt`, JSON-LD updates:**
  - Updated [seo.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/lib/seo.ts), [sitemap.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/sitemap.ts), [robots.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/robots.ts), [llms.txt/route.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/llms.txt/route.ts), [page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/page.tsx), [ar/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/ar/page.tsx), [browse/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/browse/page.tsx), [ar/browse/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/ar/browse/page.tsx), [books/[id]/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/books/%5Bid%5D/page.tsx), [ar/books/[id]/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/ar/books/%5Bid%5D/page.tsx), [sellers/[id]/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/sellers/%5Bid%5D/page.tsx), and [ar/sellers/[id]/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/ar/sellers/%5Bid%5D/page.tsx) so `canonical`, `hreflang` (`ar` → `/...`, `en` → `/en/...`, `x-default` → `/...`), and JSON-LD match the new root-Arabic structure (also fixed [ar/books/[id]/page.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/app/ar/books/%5Bid%5D/page.tsx) to use `buildBookMetaDescription(book, "ar")` and emit `Book` + `BreadcrumbList` JSON-LD).
- **Defect #4 (Unified cover display rule):**
  - Verified across [BookCard.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/BookCard.tsx), [BookRow.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/BookRow.tsx), [Catalogue.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/Catalogue.tsx), [CoverView.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/CoverView.tsx), [BookCover.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/BookCover.tsx), [BookGallery.tsx](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/components/BookGallery.tsx), and [dictionary.ts](file:///media/mahmoud/D/eyad/azbakeya/azbakeya-frontend/src/lib/i18n/dictionary.ts) (`sell.photosNote`): every card/row/gallery passes `coverUrl` (or `photos[0]`) first and falls back to `/covers/{isbn}` then `/covers/search` then condition plate; sell form wording matches reality.

## 2. Section 7 — Decisions Closed & Open Items

- **Closed — Root `/` locale cutover:** Completed in Batch 5b (Arabic served at `/`, English at `/en`, `301` redirects from `/ar` and `/ar/:path*` to `/` and `/:path*`).
- **Closed — Defect #12 (QA accounts & removed listings):** Eyad's decision recorded: **archive only (soft-delete/ban via moderation), no manual DB hard delete**.
- **Still Open (Deliberately Unimplemented Handlers):**
  - **Push (popup) and Email (Gmail) outbox delivery handlers** in `Azbakeya.Worker` (`process-outbox`): deliberately unimplemented until a push provider / async email queue is wired. Unhandled push/email events are marked `status = 'SKIPPED'` (`processed_at` left `NULL`) with a warning log and `Skipped` counter.

## 3. Verification Results (Docker — `node:22-alpine`)

| Check | Result |
| --- | --- |
| `npx next typegen` | **Passed** |
| `npx tsc --noEmit` | **Passed (0 errors)** |
| `npm run lint` | **Passed (0 errors, 14 pre-existing warnings)** |
| `npm run test` | **Passed** |
| `npm run build` | **Succeeded** |
| Locale cutover + SEO assertions script | **PASSED** |

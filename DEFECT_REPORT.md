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

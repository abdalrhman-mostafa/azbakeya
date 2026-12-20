# Azbakeya backend

Backend for the Azbakeya marketplace (books, stationery, exchange), built from the
supplied PostgreSQL schema and build spec.

## Layout

```
Azbakeya.slnx                  solution (slnx format, .NET 10)
src/Azbakeya.Api               ASP.NET Core host: DI, middleware, endpoints wiring
src/Azbakeya.Worker            background jobs host (stage 7 work, still a stub)
src/Azbakeya.Domain            entities and enums, no dependencies
src/Azbakeya.Application       abstractions (repository and service interfaces)
src/Azbakeya.Infrastructure    Dapper repositories, Argon2, sessions, DbUp migrator
Modules/Azbakeya.Modules.Auth  registration, login, logout, CSRF, session cookie
Modules/Azbakeya.Modules.Users profile edits, governorate and district lookups
database/migrations            DbUp scripts, applied in filename order
tests/Azbakeya.UnitTests       pure unit tests
tests/Azbakeya.IntegrationTests HTTP tests against the real database
```

## Requirements

- .NET SDK 10.0
- PostgreSQL 16 (the schema uses `core.uuid_v7()`, `normalize_ar()`, `to_prefix_tsquery()`
  and a partial GIN index; it was developed against 16 and smoke-tested on 14.25)
- Docker and Docker Compose, or a local PostgreSQL you point the connection string at

## Run with Docker Compose

```bash
cp .env.example .env      # then set POSTGRES_PASSWORD
docker compose up --build
```

The API listens on `http://localhost:8080`. Migrations run at startup because
`Database__AutoMigrate` is `true` in the compose file.

## Run locally

```bash
export ConnectionStrings__Postgres='Host=127.0.0.1;Port=5432;Database=azbakeya;Username=postgres'
dotnet run --project src/Azbakeya.Api -- --migrate    # apply migrations, then exit
dotnet run --project src/Azbakeya.Api                 # start the API
```

`--migrate` runs DbUp against `database/migrations` and exits with a non-zero code if a
script fails. `Database:AutoMigrate=true` makes the host migrate on boot instead.

## Migrations

DbUp applies each `.sql` file once, in filename order, inside a transaction, and records it
in `public.schemaversions`. Never edit a migration that has been applied; add the next
numbered script. `001_initial_schema.sql` is the supplied schema verbatim.

## Schema notes (read before touching migrations)

- `001_initial_schema.sql` is the supplied schema, trimmed at the end. The original paste runs
  past the last DDL statement into a stray `..` and then the heading of the next document, which
  made DbUp fail with `syntax error at or near ".."`. Nothing was removed except that trailing text.
- `002_seed_districts.sql` seeds 52 districts across the 27 governorates. The schema comment says
  districts load from a CSV that was never supplied, so this migration stood in for it.
- `003_full_districts.sql` replaces that starter set with the full administrative list: 399 units
  (qism, markaz, new city) across all 27 governorates, from the "Egypt governorates, cities &
  villages" dataset (github.com/Zeyad-Mohamed1/egypt-governorates-cities-villages, `centers.json`,
  base_2017, fetched 2026-12-18). It deletes the 002 rows first, except any row a user, listing,
  branch or campaign already points at, so no existing record breaks. Villages are not included:
  a seller picks the district, not the village.
- `004_listing_publisher.sql` adds `catalog.listings.publisher`, filled by the ISBN lookup.
- Genres are seeded by the supplied schema itself, not by a migration of ours.

## Background worker

`src/Azbakeya.Worker` is a separate host. Every job is idempotent and safe to re-run.

| Job | What it does | Cadence |
| --- | --- | --- |
| `expire-listings` | ACTIVE listings past `expires_at` become EXPIRED | every tick |
| `expire-proposals` | PENDING exchange proposals past `expires_at` become EXPIRED | every tick |
| `process-outbox` | Drains `core.outbox_events` with `for update skip locked` | every tick |
| `cleanup-uploads` | Deletes R2 objects no photo row references, older than 24h | every tick |
| `rollup-ad-stats` | Yesterday's raw ad events into `ads.campaign_daily_stats` | daily |
| `ensure-ad-partitions` | Creates the ad event partitions for the next two months | daily |
| `housekeeping` | `core.run_housekeeping()`: outbox, OTP and session retention | daily |

Run everything once and exit (useful in a cron or a smoke test):

```bash
dotnet run --project src/Azbakeya.Worker -- --run-once
```

Push and email delivery are **not** implemented: no provider is integrated, so outbox events are
recorded, marked processed and reported as having no delivery handler.

## Documentation

`docs/` holds the security, privacy, retention, incident, legal and policy documents, each separating
what is implemented in code, what is an operational procedure, what needs Egyptian counsel and what
needs a registration. Start at [docs/README.md](docs/README.md).

The API publishes OpenAPI at `/openapi/v1.json`.

## Not implemented yet

- Google sign-in. The config keys exist (`Google:ClientId`, `ClientSecret`, `RedirectUri`) and the
  CSRF exempt list has the routes reserved, but the OAuth flow itself is not written. Do not treat
  it as working until it has been run against real Google credentials.
- Image upload works only when `Storage:*` is set for a Cloudflare R2 bucket. With no credentials
  the photo endpoints return 503 rather than pretending an upload happened.
- Payment capture for plans and campaigns (Paymob, Fawry, InstaPay). Campaigns can be drafted, but
  activation is refused with a 409 until a payment provider confirms payment, because nothing may
  go live for free. `ads.payments` is ready for the provider reference when that work happens.
- The background worker (stage 9). Exchange proposals carry `expires_at` and
  `IExchangeRepository.ExpireStaleAsync` is written and callable, but nothing calls it on a timer
  yet, so an expired proposal stays PENDING until someone accepts it or the worker exists.

## Tests

```bash
dotnet test Azbakeya.slnx
```

The integration tests need a reachable PostgreSQL with the migrations applied; they read
`ConnectionStrings:Postgres` from the `ApiFactory` in `tests/Azbakeya.IntegrationTests`.

## API surface so far

| Method | Route | Notes |
| --- | --- | --- |
| POST | `/api/auth/register` | individual or bookstore; sets the session cookie |
| POST | `/api/auth/login` | email and password |
| POST | `/api/auth/logout` | revokes the session |
| GET | `/api/auth/me` | current user, or 401 |
| GET | `/api/auth/csrf` | issues the double-submit CSRF cookie |
| PATCH | `/api/users/me` | profile fields; needs `X-CSRF-Token` |
| GET | `/api/locations/governorates` | 27 governorates |
| GET | `/api/locations/governorates/{id}/districts` | districts for one governorate |
| GET | `/api/genres` | the 12 seeded genres |
| GET | `/api/catalog/books` | catalog search by normalized title |
| POST | `/api/catalog/books` | create a master book, and an edition when an ISBN is given |
| GET | `/api/listings` | search: `q`, `genreId`, `governorateId`, `districtId`, `language`, `condition`, `listingType`, `sellerType`, `minPrice`, `maxPrice`, `sort`, `page`, `pageSize` |
| GET | `/api/listings/mine` | the caller's listings, any status |
| GET | `/api/listings/{id}` | one listing with its photos |
| POST | `/api/listings` | create; SALE and BOTH need a price, EXCHANGE must not have one |
| PATCH | `/api/listings/{id}` | edit; seller only, not after SOLD or EXCHANGED |
| POST | `/api/listings/{id}/status` | status transitions, seller only |
| POST | `/api/listings/{id}/photos/presign` | short-lived presigned R2 PUT |
| POST | `/api/listings/{id}/photos` | confirm an upload; verifies type and size in storage |
| DELETE | `/api/listings/{id}/photos/{photoId}` | remove a photo row |
| GET/PUT/DELETE | `/api/favorites` | list, add, remove |
| GET/POST | `/api/chat/conversations` | list, or open one about a listing |
| GET/POST | `/api/chat/conversations/{id}/messages` | read (paginated by `before`), send |
| POST | `/api/chat/conversations/{id}/read` | clear unread, and the bell entry for that thread |
| GET | `/api/chat/unread` | what the nav badge asks for: threads and messages waiting |
| GET/POST | `/api/exchange/proposals` | list mine, create a swap proposal |
| GET | `/api/exchange/proposals/{id}` | one proposal, participants only |
| POST | `/api/exchange/proposals/{id}/counter` | receiver counters; the parent becomes COUNTERED |
| POST | `/api/exchange/proposals/{id}/accept` | receiver accepts, transaction with row locks |
| POST | `/api/exchange/proposals/{id}/decline` | receiver declines |
| POST | `/api/exchange/proposals/{id}/cancel` | proposer cancels |
| POST | `/api/exchange/proposals/{id}/complete` | either party marks the handover done |
| GET/PUT | `/api/bookstores/me` | store profile |
| GET | `/api/bookstores/{userId}` | public store page with the verified badge |
| GET/POST/PATCH/DELETE | `/api/bookstores/me/branches` | branches and working hours |
| POST | `/api/moderation/reports` | report a listing, once per user |
| GET | `/api/moderation/admin/reports` | admin queue |
| POST | `/api/moderation/admin/reports/{id}/review` | admin decision, hides on a valid report |
| POST | `/api/moderation/admin/listings/{id}/hide`, `/restore` | admin listing actions |
| POST | `/api/moderation/admin/users/{id}/suspend`, `/ban` | admin account actions |
| GET | `/api/notifications` | inbox with unread count; a message writes one `MESSAGE` row per conversation, refreshed rather than stacked |
| POST | `/api/notifications/{id}/read`, `/read-all` | read state |
| GET/PUT | `/api/notifications/preferences` | channel preferences |
| POST/DELETE | `/api/notifications/push-tokens` | device tokens |
| GET | `/api/plans` | active bookstore plans |
| GET/POST/PATCH | `/api/ads/campaigns` | a bookstore's campaigns; drafts only |
| POST | `/api/ads/campaigns/{id}/activate`, `/pause` | activation needs a paid campaign |
| POST | `/api/ads/events` | impression and click ingestion |
| GET | `/api/ads/placement` | the campaign to show for a governorate and genre |
| GET | `/health`, `/health/ready` | liveness, database readiness |

## Auth model

- Passwords: Argon2id, m = 19456 KiB, t = 2, p = 1, 16-byte salt, 32-byte hash, stored in
  PHC string format so parameters travel with the hash.
- Sessions: a 256-bit random token in an HttpOnly `azb_session` cookie; only its SHA-256
  hash is stored in `auth.user_sessions`. The account is re-read on every request, so a
  suspension takes effect immediately.
- CSRF: double-submit. `GET /api/auth/csrf` sets a readable `azb_csrf` cookie, and every
  unsafe `/api` request must send the same value in `X-CSRF-Token`.
- Rate limits: 10 requests per minute per IP on the `auth` policy.
- Security headers and a deny-all CSP are applied to every response.

# Running Azbakeya

**The backend and the frontend are two separate folders and two separate processes.** Nothing is
merged, nothing is bundled together. The API and the worker are .NET services; the site is a Next.js
app that talks to the API over HTTP. You run three things: the API, the worker, and the site.

Everything in this file was executed on the machine that built this project before it was written
down. Where something could not be executed, it says so.

**This file is for running it on your own machine.** Putting it on a real server - a domain, TLS, a
mail provider, photo storage, the production compose file - is [DEPLOY.md](DEPLOY.md). The two share
nothing but the settings they mention.

## Working on this repository

**Branches are kept.** No branch is deleted, force-pushed over, or reset - including branches that
look merged, finished or dead. He wants them kept, so a branch that appears to have served its
purpose stays where it is. Deleting one takes his word, asked for first.

`main` is the only branch that deploys. Work from any other branch reaches `main` as named commits
that have been read, or as a pull request reviewed line by line, never as a merge that drags a
branch's whole history in unread.

## What you need

| Tool | Version used and verified here | Notes |
| --- | --- | --- |
| .NET SDK | 10.0.405 | `dotnet --version` must print a 10.x version |
| PostgreSQL | 14.25 was used here | The schema targets 16+. Nothing failed on 14.25, but 16 is the supported version |
| Node.js | 22.x or newer | Next.js 16 needs a modern Node |
| Docker | optional | Only for the compose path, which was never run here |

Install the .NET SDK on Linux or macOS:

```bash
curl -sSL https://dot.net/v1/dotnet-install.sh | bash -s -- --channel 10.0
export PATH="$HOME/.dotnet:$PATH"
dotnet --version          # must print 10.x
```

On Windows use the installer from https://dotnet.microsoft.com/download/dotnet/10.0, then
`dotnet --version` in a new terminal.

## Step 1: create the database

The schema needs a UTF-8 database with a non-`C` locale, because Arabic tokenisation is checked by a
self-test inside the first migration. If the locale is wrong, the migration fails with an explicit
message rather than half-working.

```bash
# Add -h / -p if your PostgreSQL is not on the default socket and port,
# for example: createdb -h 127.0.0.1 -p 5433 --encoding=UTF8 --locale=C.UTF-8 azbakeya
createdb --encoding=UTF8 --locale=C.UTF-8 azbakeya
psql -d azbakeya -c "select current_database(), pg_encoding_to_char(encoding), datcollate from pg_database where datname = current_database();"
```

Confirm: the query prints `azbakeya`, `UTF8`, and a UTF-8 collation.

## Step 2: configure the backend

The API reads standard ASP.NET Core configuration. Environment variables use `__` for nesting, so
`ConnectionStrings:Postgres` becomes `ConnectionStrings__Postgres`.

### Required

| Variable | Example | What it is |
| --- | --- | --- |
| `ConnectionStrings__Postgres` | `Host=127.0.0.1;Port=5432;Database=azbakeya;Username=postgres;Password=yourpassword` | The only setting with no default. The API refuses to start without it |

### Optional, with the defaults the code uses

| Variable | Default | What it does |
| --- | --- | --- |
| `Database__AutoMigrate` | `false` | `true` makes the API apply migrations on boot |
| `Database__MigrationsPath` | `database/migrations` | Where the `.sql` files are |
| `Auth__SessionDays` | `30` | Session lifetime |
| `RateLimiting__AuthPermitLimit` | `10` | Register, login, forgot and reset requests per minute, per route and per client address |
| `RateLimiting__PublicPermitLimit` | `300` | Seller-card and listing-list requests per minute, per route and per client address. Server-rendered pages share the proxy's address, so this budget is shared by everyone the proxy serves |
| `RateLimiting__UploadPermitLimit` | `60` | Presigned photo uploads per person per `RateLimiting__UploadWindowMinutes` (default 10). The URL is signed for one exact size, so this bounds how many objects one account can ask for |
| `Proxy__KnownProxies__0` | `127.0.0.1` | One address per entry (`__0`, `__1`, ...) allowed to set `X-Forwarded-For`. Nothing but loopback is trusted by default |
| `Proxy__KnownNetworks__0` | `172.16.0.0/12` | One CIDR per entry, for a proxy or load balancer that connects from a whole subnet |
| `Proxy__ForwardLimit` | `1` | How many proxy hops to walk. `1` means the right-most `X-Forwarded-For` entry, which is the one the nearest trusted proxy wrote |
| `Cors__AllowedOrigins__0` | empty | One variable per origin, `__0`, `__1`, ... An empty list means no cross-origin access at all |
| `ASPNETCORE_URLS` | `http://localhost:5000` | Where Kestrel listens. Use `http://127.0.0.1:5080` to match the examples below |
| `ASPNETCORE_ENVIRONMENT` | `Production` | `Development` relaxes the secure-cookie flag and enables OpenAPI |

### Image uploads (Cloudflare R2), all optional

Leave these empty and, **in Development only**, uploaded photos are written to local disk and served
by the API itself: `Storage:LocalRoot` (default `App_Data/uploads` next to the built API) and the
routes `/api/dev/uploads/...`. A fresh checkout can list a book with photos with no Cloudflare
account, and the listing's gallery shows them. The API logs one line at startup saying where the
files are going.

Outside Development, leaving these empty keeps the documented behaviour: the photo endpoints answer
`503 Image storage is not configured on this server`, and the sell form shows that sentence instead
of losing the photo.

| Variable | Example |
| --- | --- |
| `Storage__Endpoint` | `https://<account-id>.r2.cloudflarestorage.com` |
| `Storage__Bucket` | `azbakeya-photos` |
| `Storage__AccessKey` | your R2 access key id |
| `Storage__SecretKey` | your R2 secret |
| `Storage__Region` | `auto` |
| `Storage__PublicBaseUrl` | empty. Ignored: photos are read through `GET /api/uploads/...`. The bucket's own policy decides whether its objects are public; the app does not assume they are private |
| `Storage__MaxUploadBytes` | `5242880` |
| `Storage__MaxPhotosPerListing` | `8` |
| `Storage__LocalRoot` | `App_Data/uploads` under the API's build output | Development only: where the local stand-in for R2 keeps uploaded photos when no bucket is configured |
| `Storage__UploadUrlTtlSeconds` | `900` |

### Google sign-in, optional

| Variable | Example | What it is |
| --- | --- | --- |
| `Google__ClientId` | `1234.apps.googleusercontent.com` | From Google Cloud Console |
| `Google__ClientSecret` | `GOCSPX-...` | From Google Cloud Console |
| `Google__RedirectUri` | `http://localhost:3000/api/auth/google/callback` for local work, `https://azbakeya.com/api/auth/google/callback` in production | Must match the console exactly, character for character; register each one you use. It is on the **site's** origin, not the API's |
| `Google__FrontendOrigin` | `http://localhost:3000` for local work, `https://azbakeya.com` in production | Where the callback sends the browser afterwards |

Leave any of the first three empty and the two Google routes answer 503 with a message saying so;
nothing else changes. The exact console steps (consent screen, client, redirect URIs, scopes) are in
`CHANGES-contact-auth-import-ci.md`.

### Email, for the verification and reset links

`Email__Provider` is `console` by default, and it sends nothing. In Development it writes the whole
message, link included, to the API's log, which is how the flows work on a fresh checkout with no
account anywhere. **Outside Development it writes the envelope only.** The body carries single-use
verification and reset links, so it is never logged there, and the API says so at startup with the
settings it wants. For a real deployment set `Email__Provider=smtp` and fill in the SMTP rows below;
until then nobody can confirm an address or reset a password.

| Variable | Default | What it does |
| --- | --- | --- |
| `Email__Provider` | `console` | `console` or `smtp` |
| `Email__FromAddress` | `no-reply@azbakeya.local` | The From address |
| `Email__FromName` | `Azbakeya` | The From name |
| `Email__AppBaseUrl` | `http://localhost:3000` | Where the emailed links point: the site, not the API |
| `Email__VerifyTokenHours` | `24` | How long a confirmation link lives |
| `Email__ResetTokenMinutes` | `60` | How long a reset link lives |
| `Email__Smtp__Host` | empty | Provider SMTP host |
| `Email__Smtp__Port` | `587` | |
| `Email__Smtp__Username` | empty | |
| `Email__Smtp__Password` | empty | Never commit this |
| `Email__Smtp__Security` | `starttls` | `starttls`, `ssl` or `none` |

### Web Push

Push is off until a VAPID pair is configured. The pair is configuration, not code: generate it once,
put it in `.env`, and never commit it. The private key signs every push; the public key is the one the
browser subscribes with, so the frontend needs it too.

| Key | Default | What it is |
| --- | --- | --- |
| `Push__VapidSubject` | empty | A `mailto:` or `https:` address identifying whoever runs the site (RFC 8292). Falls back to `mailto:no-reply@azbakeya.local` |
| `Push__VapidPublicKey` | empty | Public half, base64url. Also goes to the frontend as `VAPID_PUBLIC_KEY` |
| `Push__VapidPrivateKey` | empty | Private half, base64url. Secret: never commit it |
| `Push__SiteUrl` | `http://localhost:3000` | Where a notification's link points. Set it to `SITE_ORIGIN` |
| `VAPID_PUBLIC_KEY` (frontend) | empty | The same public key. Read at render time, so rotating the pair needs a restart and no rebuild |

Generate a pair (the browser wants the raw keys, base64url, no PEM):

```bash
openssl ecparam -name prime256v1 -genkey -noout -out vapid-private.pem
openssl ec -in vapid-private.pem -pubout -out vapid-public.pem
python3 - <<'EOF'
import base64, subprocess
def raw(path, public):
    der = subprocess.run(["openssl", "ec", "-in", path, "-pubout" if public else "", "-outform", "DER",
                          "-conv_form", "uncompressed"], capture_output=True).stdout
    return base64.urlsafe_b64encode(der[-65:] if public else der[-32:]).rstrip(b"=").decode()
print("VAPID_PUBLIC_KEY=" + raw("vapid-public.pem", True))
print("VAPID_PRIVATE_KEY=" + raw("vapid-private.pem", False))
EOF
```

Web Push needs HTTPS: a browser refuses to subscribe on plain http, apart from localhost. Everything
else about the feature works without it, but a real delivery can only be seen on the real site.

### The worker

The worker reads `ConnectionStrings__Postgres`, `Worker__IntervalSeconds` (default `60`), and the same
`Storage__*` keys for upload cleanup.

### Example shell setup

```bash
export ConnectionStrings__Postgres='Host=127.0.0.1;Port=5432;Database=azbakeya;Username=postgres;Password=yourpassword'
export ASPNETCORE_ENVIRONMENT=Development
export ASPNETCORE_URLS='http://127.0.0.1:5080'
```

## Step 3: apply the migrations

From the backend folder (`azbakeya-backend/`):

```bash
dotnet run --project src/Azbakeya.Api -- --migrate
```

Confirm: on a fresh database a first run applies every migration present in `database/migrations` and
reports them, ending with `Migrations successful=True executed=<n> error=(null)` and exit code 0, where
`<n>` is however many migrations the repository holds at the time you run it. Run it again and it
prints `executed=0`, which is how you know it is idempotent.

Check the result directly:

```bash
psql -d azbakeya -c "select count(*) from information_schema.tables where table_schema in ('auth','catalog','chat','exchange','moderation','ads','notifications','core');"
psql -d azbakeya -c "select count(*) from auth.governorates;"     # expect 27
psql -d azbakeya -c "select count(*) from auth.districts;"        # expect 399
psql -d azbakeya -c "select count(*) from catalog.genres;"        # one row per genre the migrations seed, not a fixed number
psql -d azbakeya -c "select slug, importance_rank from catalog.genres order by importance_rank;"  # the order the site shows them in; edit these numbers to change it
```

## Step 4: start the API

```bash
dotnet run --project src/Azbakeya.Api --urls http://127.0.0.1:5080
```

Confirm:

```bash
curl -s http://127.0.0.1:5080/health                 # {"status":"ok"}
curl -s http://127.0.0.1:5080/health/ready           # {"status":"ready"}
curl -s http://127.0.0.1:5080/api/locations/governorates | head -c 120
```

Leave it running in its own terminal.

## Step 5: start the worker

In a second terminal, with the same `ConnectionStrings__Postgres` exported:

```bash
dotnet run --project src/Azbakeya.Worker
```

Confirm: it starts and logs nothing alarming. To run every job once and exit instead (useful as a
smoke test):

```bash
dotnet run --project src/Azbakeya.Worker -- --run-once
```

That prints one line per job, for example:

```
expire-listings: affected=0
expire-proposals: affected=0
process-outbox: affected=0 note=no pending events
cleanup-uploads: affected=0 note=object storage is not configured
rollup-ad-stats: affected=0
ensure-ad-partitions: affected=3
housekeeping: affected=0 note=outbox_events=0, otp_codes=0, user_sessions=0
```

`cleanup-uploads` saying "object storage is not configured" is correct when you have no R2 keys.

## Step 6: start the frontend

In the frontend folder (`azbakeya-frontend/`), in a third terminal:

```bash
npm install
export API_ORIGIN='http://127.0.0.1:5080'   # where the API is listening
npm run dev                                  # http://localhost:3000
```

For a production build:

```bash
npm run build
API_ORIGIN='http://127.0.0.1:5080' npm start
```

`API_ORIGIN` is the only environment variable the site reads. It must point at the API you started in
step 4.

### How the browser reaches the API, and why cookies work

`next.config.ts` rewrites `/api/*` to `API_ORIGIN`, so the browser only ever calls
`http://localhost:3000/api/...`. The session cookie is therefore same-site and `SameSite=Lax` lets it
through on every request. Server-rendered pages call `API_ORIGIN` directly.

If you point the browser at the API's own origin instead, the cookie becomes cross-site and the
browser will not send it. Keep the rewrite.

### Behind a proxy: the address the API sees, and the rate limiter

The API rate limits per route and per client address, so it has to know the real client address. When
something sits in front of it (the Next server in the documented setup, a load balancer, Cloudflare),
the socket address is the proxy's and the real address is in `X-Forwarded-For`. The API reads that
header **only from a proxy you name**, because a header any client can write is a header any client
can lie in: a client that can choose its own address can also choose a fresh rate-limit bucket every
request.

| Where the API sits | What to set |
| --- | --- |
| Local, browser -> Next on `localhost:3000` -> API on `127.0.0.1:5080` | Nothing. Loopback is trusted by default |
| Docker Compose, frontend or proxy in another container | `PROXY_KNOWN_NETWORKS=172.16.0.0/12` (the compose default), or the exact subnet if you fixed one |
| Nginx, Caddy, Traefik or a cloud load balancer on the same host | `Proxy__KnownProxies__0=<the proxy's address>`, for example `127.0.0.1` when the proxy is on the same host |
| Cloudflare in front of the origin | `Proxy__KnownNetworks__0=<each Cloudflare range>`, and firewall the origin so only Cloudflare can reach it. Trusting `0.0.0.0/0` is the same as trusting nobody |

With `ForwardLimit=1` the API takes the right-most `X-Forwarded-For` entry, the one the nearest
trusted proxy wrote, and ignores anything the client put to its left. A mistyped address or network
stops the API at startup with the setting named, rather than silently trusting nobody.

The same address is what the session and email-token rows record, so with the proxy configured the
audit trail shows the visitor rather than the proxy.

The limiter has two policies, both one fixed window per minute per route per address:

- `auth` (`RateLimiting__AuthPermitLimit`, default 10): register, login, forgot-password,
  reset-password and the verification resend. Each route has its own budget, so a burst of
  registrations cannot lock people out of logging in.
- `upload` (`RateLimiting__UploadPermitLimit`, default 60 per 10 minutes): presigned photo
  uploads, counted per signed-in person rather than per address. Each URL is signed for one
  exact byte count, so this is the second half of the upload ceiling.
- `public` (`RateLimiting__PublicPermitLimit`, default 300): the seller card and the listing list,
  the two reads a scraper walks to collect contact details.

If you see `429` by hand while developing, raise the limit for local work rather than removing it:
`RateLimiting__AuthPermitLimit=100`.

Confirm the whole chain:

```bash
curl -s http://localhost:3000/browse | grep -c "Browse Books"     # the page renders
curl -s http://localhost:3000/api/locations/governorates | head -c 80   # JSON through the rewrite
```

Then in a browser: open http://localhost:3000/browse, create an account at /register, list a book at
/sell, and it appears on /browse and in /dashboard.

## Step 7: fill a development database with test data

An empty site is hard to judge: no listings to browse, no conversations, nothing on the dashboard.
This fills it with accounts, books, messages and exchanges in one command.

From the backend folder:

```bash
dotnet run --project src/Azbakeya.Api -- --seed
```

It applies any pending migration first, then writes the data and prints what it made, ending with the
login for every account it created. Expect a summary like this, and exit code 0:

```
  accounts         8  (8 created, 0 already there)
  stores           3  (3 created), 6 branches (6 created)
  listings        56  (56 created, 0 already there; 3 sold, 1 draft, the rest active or moved by an accepted exchange)
  favourites       6  (6 created, 0 already there)
  conversations    7  (7 created, 0 already there), 14 messages
  proposals        5  (5 created, 0 already there, 5 moved on)
```

### The safety rule

**It refuses to run anywhere but Development.** With `ASPNETCORE_ENVIRONMENT` unset or set to
Production it prints why and exits 1 without touching the database, because it creates accounts with a
known password. `dotnet run` sets Development for you from `launchSettings.json`; if you have exported
`ASPNETCORE_ENVIRONMENT=Production` in the same shell, unset it.

`--seed-force` overrides the refusal, for a scratch database and nothing else:

```bash
dotnet run --project src/Azbakeya.Api -- --seed --seed-force
```

### It is safe to run twice

Running it again creates nothing, changes nothing and still exits 0, so it can be re-run after a
partial failure. Each account is matched by email, each listing by its seller and ISBN, each
conversation by the buyer, the seller and the listing, and each proposal by its target. Editing the
data and re-running updates what it already made: a listing changed to `SOLD` in the file is marked
sold in the database.

Everything is written through the application's own services, never with SQL: passwords are hashed by
the real hasher, accounts and listings pass the same validators the API uses, and an exchange
proposal is declined by declining it. So the seeded accounts sign in through the normal login route.

### What it creates

| | |
| --- | --- |
| Accounts | 8: five individuals and three bookstores, across Cairo, Giza, Alexandria and Dakahlia. All email-verified, all with a WhatsApp number. |
| Bookstores | Three shops with six branches between them (3, 2 and 1), each branch with a street address, a real district, a phone and opening hours. |
| Listings | 56, in Arabic and English, across genres, conditions and prices, for sale, for exchange and both. Three sold, one draft, and two pairs reserved or exchanged by the accepted proposals. |
| Books | Real ISBNs, so the covers resolve through the existing Open Library then Google Books chain instead of leaving empty plates. |
| Engagement | Six favourites, seven conversations with messages on both sides and real unread counts, and five exchange proposals covering every state: pending, declined, countered, accepted, completed. |

To start over, drop and recreate the database and run the seed again:

```bash
dropdb azbakeya && createdb --encoding=UTF8 --locale=C.UTF-8 azbakeya
dotnet run --project src/Azbakeya.Api -- --seed
```

The data lives in `src/Azbakeya.Api/Development/SeedData.cs`. `SeedDataTests` checks it at build time:
every ISBN's check digit, every genre and district name, and that no conversation or proposal points
at a book its own side does not sell.

### The logins

All eight share one password: **`Azbakeya2026`**

| Email | Name | Kind |
| --- | --- | --- |
| `nour.hassan@azbakeya.test` | نور حسن عبد الرحمن | individual, Nasr City, Cairo |
| `karim.mostafa@azbakeya.test` | كريم مصطفى الشاذلي | individual, Dokki, Giza |
| `salma.ibrahim@azbakeya.test` | سلمى إبراهيم فؤاد | individual, Sidi Gaber, Alexandria |
| `omar.tarek@azbakeya.test` | عمر طارق الجندي | individual, Mansoura, Dakahlia |
| `yasmin.ashraf@azbakeya.test` | ياسمين أشرف سليم | individual, Maadi, Cairo |
| `hello@azbakeya.test` | مكتبة الأزبكية | bookstore, Cairo — 3 branches |
| `info@darelneel.test` | دار النيل للكتاب | bookstore, Giza — 2 branches |
| `smouha@azbakeya.test` | مكتبة سموحة للكتاب | bookstore, Alexandria — 1 branch |

The addresses are on `.test`, which never resolves, so nothing can be sent to them. That is
deliberate: the accounts are already email-verified, so no confirmation link is needed, and the seed
sends no mail.

## Bulk import

`/sell/bulk` (signed in) lists many books at once from a CSV. The template is
`GET /api/listings/bulk/template`, or the "Download the template" button on the page.

The file is parsed in the browser and never uploaded, so it is read once. "Check the sheet" sends the
rows to `POST /api/listings/bulk/preview`, which writes nothing and answers with a verdict per row;
"Import" sends the same rows to `POST /api/listings/bulk/commit`, which re-checks them and inserts the
whole sheet in one transaction. If any row would fail, nothing is created and the sheet comes back
with the reasons.

Columns: `title, author, publisher, condition, price, genre, isbn, copies, cover_url, governorate,
district, language, branch`. Save from Excel as **CSV UTF-8**. Arabic values work in every column
(genre, governorate and district are matched in English or Arabic, and Arabic-Indic digits in a price
are read as numbers). One sheet holds up to 500 rows.

## Covers, districts and ISBN scanning

**Districts.** `auth.districts` holds the full administrative list: 399 units (qism, markaz, new
city) across all 27 governorates, loaded by `003_full_districts.sql`. The source is the "Egypt
governorates, cities & villages" dataset (`data/centers.json`, base_2017, which ships its own
validation suite), fetched 2026-12-18. Every governorate carries its real districts, not a starter
handful, and the register, sell and profile pickers all read that list from the API. It does **not**
include villages (5,773 of them exist) or informal neighbourhood names that are not administrative
units, so a seller picks the district the post office would use. Counts run from 6 (New Valley) to
43 (Cairo).

**Covers.** A listing shows the real cover image when there is one, in this order:

1. the image the seller uploaded, or the cover the ISBN lookup returned, stored in
   `catalog.listings.cover_url`;
2. otherwise `GET /covers/{isbn}` in the frontend, which asks Open Library first and Google Books
   second (Google Books is much better for Arabic titles), renders the result once as 1200px WebP and
   caches it per ISBN for 30 days. A source that is slow or down is a miss, not a delay: each gets
   2.5 seconds;
3. otherwise the colour block the site always drew, whose tone follows the copy's condition.

A cover that 404s or fails to load never breaks a card: it falls back to the next step. The colour
picker in the sell form is labelled as the fallback colour.

**ISBN scanning.** In the sell form, "Scan barcode" opens the camera (browser `getUserMedia` through
`@zxing/browser`), reads the EAN-13 on the back cover, checks the ISBN check digit, then calls
`GET /isbn/{isbn}`. That route asks Google Books first and Open Library second, and fills the title,
author, publisher, language, a genre guess and the cover. The seller still sets the price and the
condition. When the camera cannot start, or the ISBN is in neither source, the form says so and
offers the typed ISBN. It never pretends a scan or a lookup worked.

Two things to know:

- The camera only works on `localhost` or over HTTPS. On a plain-HTTP LAN address the browser
  refuses it and the form falls back to the typed ISBN, which is the intended behaviour.
- Google Books has a per-IP daily quota with no key. When it is exhausted the route falls through to
  Open Library automatically; the note in the form says which one answered.

## Adding books from a photograph

On the sell side, `/sell/photo` ("Add from a photo", linked from `/sell/bulk`) turns photographs of a
shelf into listings. Nothing is created from a photo: the API returns candidate rows, the seller
edits them, and the batch is imported through the same bulk endpoints as a sheet, so the same
validation, the same listing caps and the same one-transaction commit apply.

The photos are read by a vision model, so the API needs a key. Set it in the environment:

```
VISION_API_KEY=sk-...            # required; with no key the endpoint answers 503
VISION_MODEL=gpt-4o              # any vision-capable model on the endpoint below
VISION_ENDPOINT=https://api.openai.com/v1/chat/completions
```

Any OpenAI-compatible chat-completions endpoint works (OpenAI, Azure OpenAI, OpenRouter and similar):
only `VISION_ENDPOINT` and `VISION_MODEL` change. The values live in the `Vision` configuration
section, so they can also be set as `Vision__ApiKey`, `Vision__Model` and `Vision__Endpoint`.

Limits and cost: one request carries up to 5 photos of 8 MB each and returns at most 40 rows, and
one person is limited to 6 scans per 10 minutes (`RateLimiting:ShelfScanPermitLimit` and
`RateLimiting:ShelfScanWindowMinutes`). Every scan is one paid vision call. The photos are held in
memory for the request only; nothing is written to storage or to a log.

Accuracy: one shelf, photographed straight on, reads far better than a wall of shelves. Small,
angled or decorated Arabic spines are often missed. The review table reports how many books were
detected and how many matched a catalogue record, and marks the rows the model was unsure about.

## Alternative: Docker Compose

**This path was never executed.** There is no Docker daemon on the machine that built this, so the
files are written and reviewed but not proven. If you try it, expect to debug the image build first.

```bash
cd azbakeya-backend
cp .env.example .env        # then set POSTGRES_PASSWORD, and FRONTEND_ORIGIN if not localhost:3000
docker compose up --build
```

- `.env` values map to compose variables: `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`,
  `POSTGRES_PORT`, `API_PORT`, `ASPNETCORE_ENVIRONMENT`, `FRONTEND_ORIGIN`, `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`.
- The API container migrates on boot because compose sets `Database__AutoMigrate=true`.
- The API is published on `API_PORT` (default `8080`). The frontend is not part of the compose file;
  run it with `npm` and set `API_ORIGIN` to the API's published URL.

## Troubleshooting, from the failures actually hit while building this

**Every request returns 500 with `The constraint reference 'short' could not be resolved to a type`.**
ASP.NET route constraints have no `short`. Fixed in the code: the route uses `{governorateId:int}`
and casts in the handler. If you see this, you are running an older build.

**Register succeeds but every authenticated call returns 500.**
Npgsql returns `timestamptz` as `DateTime`, and Dapper could not map that into the `DateTimeOffset`
fields. Fixed with a Dapper type handler registered by `DapperConfiguration.EnsureConfigured()`. The
symptom was a 500 on `GET /api/auth/me` right after a successful registration.

**The integration tests fail with 429 Too Many Requests.**
That is the real auth rate limiter doing its job: the suite registers dozens of users from one IP.
The test host raises `RateLimiting:AuthPermitLimit` to 1000. If you see 429 by hand, wait a minute or
raise the limit for local work.

**Registering a bookstore returns 400 `storeName: Enter your store name`.**
Bookstore registration requires `storeName` in the request body. Send it, or register as
`INDIVIDUAL`.

**The migrations fail with `syntax error at or near ".."`.**
You are running an untrimmed copy of the supplied schema. `001_initial_schema.sql` in this repository
is the supplied schema with the trailing junk removed; see the note in the project README.

**The migration fails with `Database locale cannot tokenize Arabic`.**
The database was created with the `C` locale. Recreate it with `--locale=C.UTF-8` (step 1).

**`address already in use` when starting the API.**
Another process holds the port. Pick another one, and point the frontend's `API_ORIGIN` at it.

**The frontend builds but every page is empty and /browse says the catalogue is unreachable.**
`API_ORIGIN` is wrong or the API is not running. Check `curl $API_ORIGIN/health`.

**Photo upload returns 503.**
No R2 credentials are configured. That is deliberate: the API will not pretend an upload happened.

**Every book card shows a colour block instead of a cover.**
The listing has no cover URL and its ISBN has no cover in Open Library, or this machine cannot reach
`covers.openlibrary.org`. The card falls back on purpose. A listing with a stored `cover_url` shows
that image with no external call at all.

**The scan dialog says the camera did not start.**
The page is not on `localhost`/HTTPS, camera permission was refused, or the machine has no camera.
Type the ISBN in the same dialog; it goes through the same lookup.

## What is not runnable yet

- Payments: no provider, so ad campaigns cannot be activated.
- Push notifications: no provider; in-app notifications work.
- The Docker Compose path above: written, never executed on the machine this was built on. The CI
  workflow does build the image and start it against a real PostgreSQL 16, which is the closest thing
  to a proof it has had.
- Email delivery and Google sign-in: the code paths are complete, but neither has been run against a
  real provider here. The console sender is the default and needs nothing.

## CI

`.github/workflows/ci.yml` runs on push to `main`, on pull requests, and by hand. It builds the
frontend (lint, type check, build), builds the backend, applies the migrations to a PostgreSQL 16
service container, runs both test projects against it, and builds and starts the Docker image to check
`/health`. It finds the project folders itself, so it works whether they sit at the repository root
or one folder down.

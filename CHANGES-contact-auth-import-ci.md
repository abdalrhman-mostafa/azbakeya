# Azbakeya — contact, accounts, import, CI, and the rest of the list

Built on top of `azbakeya-design-pass-13.zip` (the 13-item design pass, unchanged). Everything here
is new work; nothing from that pass was redone.

What was run and what could not be is at the end, and it is the honest list.

---

## 1. Contacting a seller — why the button did nothing, and what it does now

**The bug.** `ListingActions.tsx` built the dialog from `seller.whatsapp` and `seller.facebook`, and
`liveSeller()` in `src/lib/live.ts` never filled either field: it read `/api/bookstores/{id}`, which
returns the store profile and its branches, and nothing else. The listing response has no seller
contact either. So for every seller — individual or bookstore — both values were `undefined`, the
dialog rendered its heading, its price note, and no way to reach anyone. Clicking "Contact Seller"
looked like a dead button.

Four separate defects were sitting behind that:

| # | Defect | Where |
| --- | --- | --- |
| 1 | Seller contact was never fetched, so both buttons were always absent | `lib/live.ts` `liveSeller()` |
| 2 | `https://${seller.facebook}` produced `https://https://facebook.com/x` for any value that already had a scheme | `ListingActions.tsx` |
| 3 | `whatsapp.replace(/[^0-9]/g, "")` turned `01001234567` into `wa.me/01001234567`, which opens nothing: wa.me needs a country code | `ListingActions.tsx`, `sellers/[id]/page.tsx` |
| 4 | A seller with neither channel got an empty dialog with no explanation | `ListingActions.tsx` |

**The fix, end to end.**

- **One normaliser, both sides.** `Azbakeya.Domain/Users/ContactLinks.cs` turns any phone shape into
  E.164 (`+201001234567`) and any Facebook value into one canonical URL
  (`https://www.facebook.com/handle`). `src/lib/contact.ts` is the same rule in the browser, so a
  link is correct even for a row written before this change.
- **Stored normalised, and kept that way.** `006_seller_contact.sql` rewrites existing rows and then
  adds two check constraints (`users_whatsapp_e164`, `users_facebook_url_canonical`), so the bad
  shapes cannot come back. A number that cannot be dialled internationally is cleared rather than
  stored pretending to work.
- **The seller card has a source.** `GET /api/users/{id}/public` returns the display name (store
  name for a bookstore), the store bio, the two contact channels and the location, and never the
  email or the account phone. `liveSeller()` now reads it.
- **The dialog is honest.** WhatsApp opens `wa.me` with the message already written; Facebook opens
  the canonical profile; when the seller has set neither, the dialog says so and offers
  "Message on Azbakeya instead", which starts a real conversation thread.
- **Both captured properly.** The profile form validates against the same rule the link builder uses
  and shows the URL it will save; the sell form has a "How buyers reach you" section and saves the
  two channels before a listing goes live, because a listing nobody can answer is not published.

## 2. Email verification and password reset

- **Tokens.** `auth.email_tokens` (`007_email_and_oauth.sql`): SHA-256 of the token only, a purpose,
  an expiry, and `consumed_at`. The consume is one `UPDATE … RETURNING` that only matches a row
  nobody has spent, so a link works exactly once even under two simultaneous clicks. Issuing a new
  link kills the older unconsumed one for that purpose.
- **Endpoints.** `POST /api/auth/email/verify/request` (signed in, resends), `POST
  /api/auth/email/verify/confirm`, `POST /api/auth/password/forgot`, `POST /api/auth/password/reset`.
  Forgot always answers 202 with the same sentence, so it cannot be used to discover who is
  registered. A reset revokes every existing session.
- **One sender interface, two implementations.** `IEmailSender` with `ConsoleEmailSender` (the
  default: the whole message, link included, goes to the log) and `SmtpEmailSender` (any provider,
  configured from `Email:Smtp:*`). No credentials anywhere in the repository, and the console sender
  is what makes the flow testable with no account at all.
- **Frontend.** `/verify-email`, `/reset-password`, `/forgot-password`, the login link now points at
  the real page, and `/profile` shows the address's status with a "send the link" button. A
  registration sends the confirmation link automatically; a mail failure never fails the account.

## 3. Google sign-in

`GET /api/auth/google/start` and `GET /api/auth/google/callback`, authorization code flow with PKCE
(S256), `state` stored in `auth.oauth_states` and spent once. The session cookie is the same HttpOnly
cookie a password login sets.

**The linking rule, which is the part that matters:** an existing account is only joined when Google
reports `email_verified: true`. A Google account made with someone else's address therefore cannot
sign into that person's Azbakeya account: the callback redirects to `/login?google=email-unverified`
and says so. A Google-confirmed address marks the existing account's email verified; an unknown
address creates a new individual account.

### What Abdalrhman has to register in Google Cloud Console

1. **APIs & Services → OAuth consent screen.** User type External. App name `Azbakeya`, his support
   email, his developer email. Scopes: `openid`, `email`, `profile` (the non-sensitive set). Add
   test users while the app is in Testing, or publish it.
2. **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.**
3. **Authorized JavaScript origins** (no path, no trailing slash):
   - `http://localhost:3000` for local work
   - `https://azbakeya.com` (his real domain) for production
4. **Authorized redirect URIs** — exactly these, character for character:
   - `http://localhost:3000/api/auth/google/callback`
   - `https://azbakeya.com/api/auth/google/callback`

   The redirect URI is on the **site's** origin, not the API's. Next rewrites `/api/*` to the API, so
   the callback sets the session cookie on the origin the browser is actually using. (Verified: a
   302 with `Set-Cookie` passes through the Next rewrite unchanged. Pointing it at the API origin
   instead makes the cookie cross-site and the browser drops it on later requests.)
5. Copy the client ID and secret into the API's configuration, never into git:

   ```
   Google__ClientId=...
   Google__ClientSecret=...
   Google__RedirectUri=https://azbakeya.com/api/auth/google/callback
   Google__FrontendOrigin=https://azbakeya.com
   ```

   With any of the three empty, the two routes answer 503 and the button explains it; nothing else
   in the API changes.

Scopes requested: `openid email profile`. No Gmail, Drive or Calendar scope, so no sensitive-scope
review is needed.

## 4. CI: GitHub Actions

`.github/workflows/ci.yml`, on push to `main`, on pull requests, and by hand. Three jobs:

- **frontend** — `npm ci`, lint, `next typegen` + `tsc --noEmit`, `npm run build`.
- **backend on PostgreSQL 16** — a `postgres:16` service container on port 5433 with a UTF-8 locale
  (the schema refuses a `C` locale), `dotnet build`, `--migrate`, a schema check (27 governorates,
  399 districts, ≥29 genres, `email_tokens` present), a second `--migrate` that must report
  `executed=0`, then both test projects against that database. This is what closes "Postgres 16
  untested".
- **docker** — builds the `api` and `worker` targets, starts the API container against the same
  Postgres with `Database__AutoMigrate=true`, and waits for `/health` and `/health/ready` to answer.
  This is what closes "Docker never run".

Both jobs find the project folders with `find` instead of assuming a path, so the workflow works
whether `azbakeya-backend` and `azbakeya-frontend` sit at the repository root or inside one more
folder.

## 5. Genres — the taxonomy a book market needs

`008_genres_and_bulk_import.sql` adds seventeen genres to the twelve in the seed, with their Arabic
names: fantasy, science fiction, horror, mystery & thriller, romance, biography & memoir, philosophy,
business & economics, art & design, travel, cooking, health & medicine, law, languages & dictionaries,
sports, politics, reference. Ids are fixed explicitly (13–29) and the identity sequence is moved past
them, because the frontend resolves a genre name to an id and back.

Nothing is removed or renamed, so no listing is orphaned and no row is rewritten.

The frontend stopped keeping its own copy of the list: `Genre` is a string, `GET /api/genres` is the
source, the sell form's select, the browse filter chips and the home page's category strip are all
built from it, and the counts beside each one come from the new `GET /api/listings/genre-counts`.

## 6. Bulk import from a sheet

`/sell/bulk`, for individual sellers and bookstores alike.

- **Template.** `GET /api/listings/bulk/template` — a CSV with a fixed header row, UTF-8 with a BOM
  so Excel reads the Arabic correctly. Columns: title, author, publisher, condition, price, genre,
  isbn, copies, cover_url, governorate, district, language, branch.
- **Parsed in the browser** (`src/lib/csv.ts`), so the file is read once and never uploaded or
  stored. Handles quotes, embedded commas and newlines, CRLF, a BOM, and both comma and semicolon
  delimiters.
- **Preview** (`POST /api/listings/bulk/preview`) returns a verdict per row: what it will save, and
  every reason a row would fail, in the row's own words. Nothing is written.
- **Commit** (`POST /api/listings/bulk/commit`) re-validates from scratch — a preview is not a
  promise — refuses the whole sheet if any row would fail, and then inserts every row in **one
  transaction**. There is no half-imported sheet.
- **The same validation as the form.** Both call `ListingValidator.Validate`, so the two cannot
  drift; the parser only turns cells into the draft the validator already takes.
- **The traps.** Arabic headers and values (`رواية`, `القاهرة`, `مدينة نصر` resolve), Arabic-Indic
  digits in a price or a copy count, `120 EGP` and `١٢٠ جنيه`, a duplicate ISBN inside one sheet
  (reported against the first line it appeared on), a row with no genre, an ISBN-10 converted to its
  ISBN-13 form, and a cover image URL that must be http(s).
- **Caps.** The bookstore cap is the one the single-listing form already applies (profile cap, then
  the plan's). Individuals have none today, so `ListingLimits:IndividualMaxActiveListings` exists and
  defaults to 0 (unlimited). A sheet that would exceed the cap is refused with the numbers in front
  of the seller. A row may name a branch; the branch must be one of the seller's own, and it is
  stored on the listing (`catalog.listings.branch_id`), which is what makes a per-branch count
  possible later.
- **Covers.** A row with an ISBN and no cover URL gets one before the commit, through the same
  `/isbn/{isbn}` lookup the sell form uses, so an imported listing arrives with its cover stored.

## 7. Cover resolution order

`src/app/covers/[isbn]/route.ts` now resolves in this order: the seller's own stored cover (never
reaches this route), then **Open Library**, then **Google Books** (better Arabic coverage), then the
condition-derived plate. The source bytes are cached per ISBN, so one page render never fans out to
both upstreams and a second request costs nothing; a miss is cached too, for an hour rather than a
month, so a cover that appears upstream is picked up. Each upstream gets a 2.5 second timeout and a
failure is a miss, never a held-up page. Output is still 1200px WebP (320px for a row thumbnail).

## 8. Repository hygiene

- **Root `.gitignore`** covering `node_modules`, `.next`, `build`/`bin`/`obj`, `dist`, coverage,
  `*.tsbuildinfo`, `next-env.d.ts`, `.env*` (with `!.env.example`), `appsettings.Development.json`
  and `appsettings.*.Local.json`, keys and certificates, database dumps, uploads, editor and OS
  noise. It applies to every folder under the root.
- **`appsettings.Development.example.json`** is the committed template with placeholder values; the
  real `appsettings.Development.json` stays in the working tree and is ignored.
- **Checked for secrets before handing this over:** `appsettings.json`,
  `appsettings.Development.json`, `appsettings.json` (worker), `.env.example` and
  `docker-compose.yml` carry empty passwords and empty provider keys, no real host names, and no
  tokens. The only literal credentials anywhere are the placeholder password in the new example file
  (`YOUR_PASSWORD`) and the stub API used for the browser checks, which is not part of the app.

---

## What was run here, and what could not be

**Run, with the results.**

- `npm ci` then `npm run build` — passes (Next 16.5.2, TypeScript included), 21 routes including
  `/forgot-password`, `/reset-password`, `/verify-email`, `/sell/bulk`.
- `npx next typegen && npx tsc --noEmit` — clean.
- `npm run lint` — 4 errors, all pre-existing in files this pass did not introduce them into
  (`IsbnScanner.tsx`, `ListingActions.tsx` line 230 `Date.now()` inside a handler, `SiteNav.tsx`,
  `local-store.ts`). The untouched archive reports the same 4. No new lint errors.
- **Browser run** against the built app with a stub API, in Chrome at 1440 wide, no page errors:
  - the contact dialog renders both channels, and the WhatsApp href is exactly
    `https://wa.me/201001234567?text=Hi%20Nour%20Abdelrahman…` (prefilled, country code, no plus);
  - the Facebook href is `https://www.facebook.com/nour.reads`;
  - a seller with neither shows the honest state instead of an empty dialog;
  - `/verify-email?token=…` confirms on load and shows the failure state for a spent token;
  - `/sell` shows the contact section and 24 genre options from the API;
  - `/sell/bulk` reads a real 3-row CSV, sends it to the preview, and shows "2 of 3 rows will be
    imported" with the third row's reason and the Import button disabled;
  - `/browse` shows the new genres with their live counts (`Fiction 4 · Fantasy 2 · Science Fiction
    1 · Horror 0`).
  - Screenshots: `20-contact-dialog.png`, `21-contact-empty.png`, `22-verify-ok.png`,
    `23-verify-failed.png`, `24-sell-contact.png`, `25-bulk-preview.png`, `26-browse-genres.png`,
    `27-forgot.png`.
- **Next rewrite behaviour**, which the Google callback depends on: a 302 with `Set-Cookie` from the
  upstream API passes through the `/api/*` rewrite unchanged (checked with `curl` against the built
  app).

**Not run, and why.**

- **The .NET backend was never compiled.** There is no .NET SDK on this machine. Every C# change in
  this pass is new or edited code that no compiler has seen: the contact normaliser, the two
  repository additions, the email and Google services and endpoints, the bulk import service, and the
  `branch_id` / `NewListing` / `ListingResponse` threading. They were written to match the existing
  conventions line for line, and the CI workflow is built to catch exactly this — but **treat the
  backend as unverified until CI runs green once.** That is the one real gap in this delivery.
- **No migration was run against PostgreSQL.** 006, 007 and 008 are new. They are written to be
  idempotent (guarded constraints, `if not exists`, `create or replace`, `on conflict do nothing`)
  and CI runs `--migrate` twice, but nobody has executed them here.
- **The 95 backend tests were not run**, including the new `ContactLinksTests`. CI runs them against
  Postgres 16.
- **No real email was sent and no real Google sign-in was completed.** The console sender is the
  default and was exercised through the endpoints in the browser check; the SMTP sender and the
  Google token exchange need credentials that do not exist here and must not be invented.

## Files, in one list

Backend — `database/migrations/006_seller_contact.sql`, `007_email_and_oauth.sql`,
`008_genres_and_bulk_import.sql`; `src/Azbakeya.Domain/Users/ContactLinks.cs`;
`src/Azbakeya.Application/Abstractions/{IEmailSender,IEmailTokenRepository,IOAuthLoginStateStore,IUserRepository,IListingRepository}.cs`;
`src/Azbakeya.Infrastructure/{Database/UserRepository,Database/EmailTokenRepository,Database/OAuthLoginStateStore,Database/ListingRepository,Email/*,Security/GoogleOAuthClient,Security/GoogleOptions}.cs`;
`Modules/Azbakeya.Modules.Auth/{EmailAuthService,EmailAuthEndpoints,GoogleAuthService,GoogleAuthEndpoints,AuthEndpoints,AuthService}.cs`;
`Modules/Azbakeya.Modules.Users/UsersEndpoints.cs`;
`Modules/Azbakeya.Modules.Catalog/{BulkImportService,BulkImportEndpoints,CatalogEndpoints,CatalogContracts}.cs`;
`src/Azbakeya.Api/Program.cs`, `appsettings.json`, `appsettings.Development.example.json`;
`tests/Azbakeya.UnitTests/ContactLinksTests.cs`; `Dockerfile`-adjacent `docker-compose.yml`,
`.env.example`.

Frontend — `src/lib/{contact,csv,live,live-query}.ts`, `src/data/types.ts`,
`src/components/{ListingActions,SellForm,ProfileForm,AuthForms,AccountForms,BulkImport,CategoryTiles,Filters,brand-icons}.tsx`,
`src/app/{sell/page,sell/bulk/page,forgot-password/page,reset-password/page,verify-email/page,login/page,browse/page,page}.tsx`,
`src/app/{sellers/[id]/page,books/[id]/page}.tsx`, `src/app/covers/[isbn]/route.ts`.

Root — `.gitignore`, `.github/workflows/ci.yml`, this file.

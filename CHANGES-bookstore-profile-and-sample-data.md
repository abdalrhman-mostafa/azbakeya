# Azbakeya — the bookstore profile, and the rest of the sample data

One commit on `main`. Two defects Abdalrhman hit on a brand new individual account, the store page
rebuilt against the API, and the sweep of everything else still reading the static arrays in
`src/data`.

---

## 1. "Bookstore profile" on an individual account

**What he saw.** On a new individual account, the dashboard showed a "Bookstore profile" button
next to "My profile", and it opened a page describing a store that is not his.

**Two defects, both real.**

| # | Defect | Where |
| --- | --- | --- |
| 1 | The link was rendered for every account type, so an individual saw it | `src/app/dashboard/page.tsx` |
| 2 | The page passed a hardcoded `storeId="s3"`, and `StoreManager` looked that up in the static `SELLERS` array, so it showed Diwan Bookstore's sample record and saved nothing | `src/app/dashboard/store/page.tsx`, `src/components/StoreManager.tsx` |

**What it does now.**

- The dashboard reads `accountType` from `/api/auth/me` and renders the link only when it is
  `BOOKSTORE`.
- `/dashboard/store` reads the signed-in user's own store from `GET /api/bookstores/me` with that
  user's cookie, and every save goes through the API: `PUT /api/bookstores/me` for the name and
  description, `PATCH /api/users/me` for the contact number, `POST`/`PATCH`/`DELETE
  /api/bookstores/me/branches` for branches. Nothing is kept in component state after a save.
- A non-bookstore account gets an honest page: this page is for bookstore accounts, here is what
  your account is, here is My profile and My listings. No empty store manager, and no upgrade path
  invented — there is none in the API today.
- A branch delete asks first. The old button removed the row from memory and nothing else.
- The store's contact is the account's WhatsApp number, which is what the public store page and
  every listing already show, so it is saved on the account rather than invented as a second column.

**Validation is the API's own rule, said in the form.** Store name 2–120 characters, description
under 2000, a branch needs a street address and a district that exists, a phone must be dialable
(`lib/phone.ts`, the one the sign-up form and the link builders use). The district picker is filtered by the chosen
governorate, which is the pair the listings API requires. API field errors are mapped back onto the
field they belong to, so a refusal reads the same as a local check.

**Opening hours** are a jsonb column and one free-text line in this UI. The manager writes
`{"note": "..."}`; `workingHoursText()` reads that, a bare JSON string, or an object keyed by day,
so a branch written by another client still shows something true.

**The public store page** (`/sellers/{id}`) now shows each branch's district, governorate and
opening hours. `liveSeller()` was setting all three to `""`, so a store that had filled them in
showed a blank line.

---

## 2. The sweep: what else was reading sample data behind the login

Fixed in this commit:

| Where | What it read | Now |
| --- | --- | --- |
| `components/StoreManager.tsx` | `SELLERS` (sample sellers and branches) | the API, as above |
| `components/ListingActions.tsx` (exchange dialog) | `BOOKS` filtered to `sellerId === "s1"`, saved to `localStorage` | your own active listings from `/api/listings/mine`, posted to `POST /api/exchange/proposals`; the optional note goes into the conversation the proposal opens |
| `components/ExchangesClient.tsx` | `bookById()` from `data/books` for the wanted book's title and cover | the listing the API already returns with the proposal (`targetTitle`, cover, plate tone) |
| `components/BookCard.tsx` | `SELLERS` as a fallback seller type | `book.sellerType`, which every listing response carries; no invented "Individual" for a store |

The exchange button is also hidden on your own listing now, because the API refuses that
proposal ("You cannot propose an exchange for your own book") and the button was an invitation to
an error.

Still on sample data, with what each needs:

| Where | What it reads | What it needs |
| --- | --- | --- |
| `src/app/admin/page.tsx:3,20` | `REPORTS` from `data/reports` | a server page that reads `GET /api/moderation/admin/reports?status=OPEN` with the admin's cookie |
| `components/AdminClient.tsx:13-14` | `useLocalList("azbakeya.reports")`, so review/hide/restore only change the browser | `POST /api/moderation/admin/reports/{id}/review`, `POST /api/moderation/admin/listings/{id}/hide`, `.../restore` — all exist |
| `components/AdminClient.tsx:9,71` | `bookById()` from `data/books` for the reported book | the report row's listing title from the API, or `GET /api/listings/{id}` per row |

The admin page is behind the admin role, and no admin account exists yet, so nobody is looking at
fabricated reports today. It is still the same class of bug and it is next.

Everything else in `src/data` is now dead: `BOOKS`, `MY_LISTINGS`, `ACTIVE_BOOKS`, `EXCHANGES`,
`CONVERSATIONS`, `NOTIFICATIONS`, `SELLERS`, `DEMO_USER`, `GOVERNORATES` have no reader outside
`src/data`. They can go once the admin page is wired. The public pages do not fall back to them —
they render the API's answer, including its empty state.

---

## 3. One API gap this found

`POST` and `PATCH /api/bookstores/me/branches` store `request.Phone` exactly as it arrives
(`Modules/Azbakeya.Modules.Users/BookstoreEndpoints.cs:70-98`). The store page normalises the number
before sending it, so what this UI writes is always dialable, but a direct API call can still store
a number no WhatsApp link can open. The fix is `ContactLinks.NormalizeWhatsApp` on both branch
endpoints with a `phone` field error, the same shape `/api/users/me` already uses.

---

## 4. What was run, and what could not be

- `npx eslint` — 0 errors, the 11 warnings that were already there.
- `npx next typegen && npx tsc --noEmit` — clean.
- `npm run build` — clean, 21 routes.
- CI (frontend lint/type check/build, backend build + migrations + both test projects on PostgreSQL
  16, docker image + `/health`) — read through the GitHub REST API; see the report for the run.

The API could not be run on the machine this was built on (no .NET SDK, no PostgreSQL there), so the
new pages were not clicked through against a live API. What that leaves unverified: the exact JSON
the store endpoints return, and the store page's rendering with a real store record. Both are
covered by the endpoints' existing integration tests and by CI's build, not by a browser here.

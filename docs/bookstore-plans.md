# Bookstore plans: what exists, what is missing, how to build it

Written 21 December 2026, before the work starts, so the next pass begins from a plan instead of
re-reading the tree. The model is decided: bookstores pay, readers do not, and nothing goes behind a
paywall for an individual seller.

## What is already in the tree

- `ads.plans` — code, name, `price_egp`, `listing_cap`, `features` (jsonb), `is_active`. Seeded, and
  served by `GET /api/plans`.
- `ads.subscriptions` — `store_user_id`, `plan_id`, `starts_at`, `ends_at`, `status`
  (ACTIVE / EXPIRED / CANCELLED).
- `auth.bookstore_profiles.listing_cap` — a hand-set cap that wins over the plan's.
- `IBookstoreRepository.GetListingCapAsync` already resolves the cap from the profile, then from an
  ACTIVE subscription whose `ends_at > now()`. **Expiry is a read-time check already**; no cron.
- `ads.campaigns` and `GET /api/ads/placement` — the promoted-slot machinery, unused by Browse today.
- `GET /api/bookstores/{userId}` — the public profile with branches and an active listing count.
- `catalog.listing_daily_views` (and `listing_viewers` from migration 013) — views per listing per day.
- `chat.external_contact_clicks` — every WhatsApp and Facebook tap, with the listing and the seller.

## What is missing

1. **A plans page** for bookstores. No `/plans` route exists. Pricing must come from configuration,
   not a hardcoded string: the page reads `GET /api/plans`, and the copy around it (what a plan
   includes) lives in configuration so he can change it without a deploy.
2. **A shop page** per bookstore. `/sellers/[id]` exists as a public card; a bookstore needs its own
   page with the name, the description and every book it has, reachable from its listings and its
   seller card.
3. **Promoted placement in Browse** — listings from a bookstore on a live plan rank above individual
   listings and are visibly marked. The label is not optional.
4. **The plan on the account** — a bookstore sees its plan, when it started and when it ends.
5. **Admin**: grant a plan to a bookstore, revoke it, and see who is on one and until when.
6. **Per-bookstore numbers**: views and contacts for the store, summed from
   `listing_daily_views` and `external_contact_clicks` across its listings.

## How each piece should be built

- **Plans page** (`/plans`): server component, reads `/api/plans`, renders the same type and quiet
  tone as the rest of the site. A plan with `is_active = false` is not shown. The page says plainly
  that readers list free, so nobody mistakes it for a paywall.
- **Shop page** (`/bookstores/[id]`): server component on `GET /api/bookstores/{userId}` plus
  `GET /api/listings?sellerId=...`, with the same card grid Browse uses. It carries the store's
  description, its branches, and a link to the listings it sells. Individual sellers keep
  `/sellers/[id]`; a bookstore's card links here instead.
- **Promoted ranking**: `ListingQuery` gains nothing user-visible; the repository orders by
  `is_promoted desc, <chosen sort>`, where `is_promoted` is true when the seller has an ACTIVE
  subscription that has not ended. The response carries `promoted` so the card can render the label.
  Promoted rows are only ever *extra* rows above the same results, never replacements.
- **The label**: one small line on the card, "Promoted", in the same muted type as the condition
  line. Not a badge, not a colour: it has to be visible without looking like an advertisement
  dressed as content.
- **Empty site**: with one real listing, a promoted row must not be able to look like the site is
  full of paid placements. The ranking only reorders; the label only appears on rows that are
  actually promoted.
- **Admin grant/revoke**: `POST /api/admin/bookstores/{userId}/plan` with a plan code and a number of
  days, and `DELETE` to cancel. Both behind the Admin policy, both writing `ads.subscriptions`, and
  both returning what the store is on now. The console lists bookstores with their plan and end date.
- **Numbers**: `GET /api/bookstores/me/numbers` for the store itself (views, contacts, per listing),
  and the same aggregate in the admin console. Sums only: no per-visitor data leaves the database.
- **Payment**: out of scope until he has a provider. The seam is `ads.subscriptions`: granting writes
  a row with `starts_at` and `ends_at`, and a future checkout writes the same row after a successful
  charge. Nothing else needs to change to plug a provider in, so the code should say that in one
  comment where the row is written rather than pretend a provider exists.

## Order of work

1. Plans page + `GET /api/plans` polish (config copy).
2. Shop page.
3. Promoted ranking and its label, with the "empty site" check.
4. Admin grant / revoke / list.
5. Per-bookstore numbers.
6. Screenshots at 390 and 1440 for each, before calling any of it done.

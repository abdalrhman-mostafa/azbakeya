# Covers: why so many books had none, and what changed

## What was wrong

Three separate things, and the first one alone was enough to leave most of a catalogue looking
empty.

1. **The cover budget was a lookup budget.** The security pass put the same fixed window in front of
   `/covers/{isbn}` as in front of `/isbn/{isbn}`: 60 requests a minute per client, counted *before*
   the per-ISBN cache. A catalogue page asks for eight to twelve covers, and asks again on every
   visit, so a person paging through the site spent the minute's budget in a few page views and every
   book after that answered `429`. `429` is an error to an `<img>`, so the card fell back to its
   plate. Measured on a production build: 70 requests for one already-resolved ISBN gave 59 `200`
   and 11 `429`.

2. **A slow second was cached as "no cover" for an hour.** The chain cached every failure as a miss,
   including a timeout, a reset connection and Google Books' `429`. One slow response from Open
   Library while a page asked for a dozen covers meant that book had no cover for an hour, on every
   page, for every visitor. This is why a book could have a cover one minute and a plate the next.

3. **A book with no ISBN could never have a cover.** The chain started at Open Library by ISBN, and
   a listing whose seller typed no ISBN (an old edition, a worn barcode, most Arabic paperbacks)
   skipped the whole chain and went straight to the plate.

Google Books is a fourth, separate finding rather than a bug: it is called without an API key, and
the anonymous per-IP daily quota is already spent from this machine, so it answers `429` to every
query. Open Library is doing all the work, and it turns out to carry the Arabic catalogue well: all
56 seeded ISBNs have a real cover there.

## What changed

- **The limit is spent on upstream calls, not on images.** A cover already resolved, or already known
  to have none, is served without touching the budget. A miss that will reach an upstream is budgeted
  at 120 a minute per client and 400 a minute per route, which is ten catalogue pages of books nobody
  has looked at yet. The `/isbn` lookup keeps its 60 a minute: that one is a deliberate action, one
  per scanned book.
- **A miss is cached only when an upstream said so.** `404`/`410` from Open Library, or a successful
  Google Books query with no cover, is a fact and is remembered for an hour. A timeout, a broken
  connection or a `429` is remembered for a minute and retried on the next page view.
- **In-flight lookups are shared**, so a page that shows the same book twice, or twenty visitors
  asking for the same ISBN at once, costs one upstream request.
- **A title and author fallback** (`/covers/search`): Open Library's search, then Google Books'
  `intitle:`/`inauthor:` query, for listings with no ISBN and for ISBNs no source knows. Only a hit
  for the *same* book is accepted: the shorter title must be contained in the longer one word for
  word, study guides and summaries are rejected outright, and a one-word match counts only when the
  longer title has a subtitle or the extra words are the same title in another script
  ("Utopia يوتوبيا"). A near miss still gets the plate, which prints the title the seller gave,
  rather than someone else's cover.
- **Placeholder rejection**: an image under 60px on either side is not a cover, which is how Open
  Library's 1x1 answers stop being treated as hits.
- **Page count from the ISBN lookup**: `/isbn/{isbn}` now returns `pageCount` (Google Books
  `pageCount`, Open Library `number_of_pages`). The sell form fills it when the seller has not typed
  one, and the bulk sheet gained a `page_count` column, filled from the lookup when the cell is
  blank. Publisher and language are filled the same way in the bulk sheet when the sheet leaves them
  empty. Neither source has an edition string, so edition stays the seller's to type.
- **The drop cap is gone** from "About this copy": the description is plain body text now, and the
  unused `.dropcap` rule is deleted.

## Verified

- 56 of 56 seeded ISBNs resolve a cover through the route (they all did before the change too; what
  broke was that a single transient failure took one out for an hour).
- 200 requests for one resolved cover: 200 `200`s, no `429`. Before: `429` after 60.
- 130 ISBNs this instance had never seen: 121 answered (a few are genuine misses), then `429`, so the
  guard against a script walking ISBNs still holds.
- Title fallback: `أمواج أكما` (Arabic, no ISBN) and `The Body Keeps the Score` (English, no ISBN)
  both render real covers; `Palace Walk` by Naguib Mahfouz returns 404 rather than the Arabic cover
  of `بين القصرين`, which is the intended behaviour.
- `npm test` (14 units: the title matcher, the sheet parser, the limiter), lint, `tsc`, `next build`,
  and `dotnet build Azbakeya.slnx` on .NET 10.

## A second fix: the verified badge on an individual seller

The seller card rendered "Verified Bookstore" beside anyone whose profile carried `verified`, and
`VerifiedPill` never looked at the account type. The API is right about the data (`verified` is
`bookstore_profiles.verified_at is not null`, so an individual is always false), but the component
believed a bare boolean, and any surface that ever sets it for a person would have printed a
bookstore badge next to their name. `VerifiedPill` now requires the seller's type and renders only
for a bookstore, so the badge cannot appear on a person by construction. Checked in Chrome: an
individual with `verified` true shows only the INDIVIDUAL chip, and a bookstore still shows the
badge.

# Azbakeya — a shop's followers hear about a new book, and a seller has a site

One branch, `feat/followers-platform-links-xlsx`, built from `main` at `70773e4`. Nothing is merged
and nothing is deployed. Four things changed, plus one page that went away.

## A new book reaches the people who follow the shop

Following a shop was a button and a number: `auth.bookstore_follows` held the rows, the shop's page
counted them, and nothing else read them. A reader who followed a shop heard about its next book
only if they happened to open the page.

Now, when a book goes live, the shop's followers are told. The notice is a `NEW_LISTING` row in
`notifications.notifications` — the same table the bell already reads — with the listing as its
entity, so pressing it opens the book. Each follower who wants push also gets a push on their
device, through the notifier messages and reservations already use.

It is written from the publish transition, not from the moment a listing is created: `POST
/api/listings` makes a draft, and a draft is a book nobody can open yet. A seller who saves a draft
tonight and publishes it tomorrow tells the shop once, when it actually goes up.

The publish request does not send any of it. It writes one row into `core.outbox_events`
(`listing.published`, with the seller, the book and its title) and answers; the worker delivers the
rows and the pushes on its next tick, so a shop with two thousand followers cannot make the seller
wait, and a push service that is slow can never be the reason a book fails to publish. The same is
true of an import: `listings.imported`, one event, delivered after the sheet's response.

Delivery is once, and the two things that make it once are worth knowing. The worker claims the
event inside the transaction that holds it, then delivers after that commits: a worker that dies
between the two loses that one notice and logs it, rather than sending it twice. And the rows it
writes are refreshes keyed on (recipient, type, entity), so even a hand-run delivery lands on the
unread row the reader already has instead of beside it. A push carries the book's tag, so a device
replaces the notification rather than stacking a second one.

The work is done once per shop, not once per follower: one read returns every follower who wants
the notice, one insert writes their rows, and the push loop follows. `NOTIFICATIONS.new_listing_enabled`
is that "who wants it": on by default, because following the shop is already the choice, and
switchable from My profile for the reader who wants messages but not every book a shop adds.

A sheet of forty-five books is one shelf arriving, so it gets one notice, not forty-five: type
`NEW_LISTINGS`, entity the shop, body "نزل ٤٥ كتاب جديد في …", and it opens the shop where the books
are. Forty-five pushes for one import is how a reader ends up turning the notice off.

## A seller's own site and TikTok

`auth.users` carries `website_url` and `tiktok_handle`, both optional, both stored in one canonical
shape and guarded by a check constraint the way the Facebook and Instagram columns already are:
`yourshop.com`, `www.yourshop.com` and `https://yourshop.com/` are one value, `http://` becomes
`https://`, and anything that is not an address on a named host — a script, a mailto, a credential
in the URL, a port that the canonical form would drop — is refused rather than saved and rendered
as a link. TikTok follows the Instagram rule: a handle, `@handle`, or the full profile link, and a
link to a video or a share link is refused instead of becoming a profile that does not exist.

They are shown in two places. On the shop's page they sit under its own description, public, the
way its address and its opening hours are: a shop's site is how it advertises itself. Beside the
contact buttons they appear with WhatsApp, Facebook and Instagram, for a signed-in visitor, on the
same rule the other channels follow.

## An .xlsx sheet imports too

The importer took a CSV because the browser could read one. A seller's spreadsheet is an .xlsx,
which is a zip of XML no browser parser on the site can open, so that file is now sent to the API
once, read there, and forgotten. `BulkSheetReader` reads the first sheet, accepts the template's
headers in either language, reports a column it does not know rather than guessing at it, and turns
a number cell that is a whole number back into digits so an ISBN typed as a number does not arrive
as 9.78995E+12. What comes back is the same row list the CSV reader builds, so the preview, the
commit and the validation are one path whatever the file was. The CSV path is unchanged.

## The covers are looked up on the server, in batches

An ISBN's cover, publisher, language and page count come from Google Books and then Open Library —
the same two sources the site's own `/isbn` route asks. That lookup used to run in the browser, one
request per row, which spent Google's anonymous quota per tab and left the page waiting on a loop of
requests it could not report on.

`POST /api/listings/bulk/covers` takes up to sixty ISBNs, looks them up four at a time, caches each
answer for a week, and answers one entry per ISBN. The importer asks in batches and shows the ISBN
count as its progress. A source that is down or rate limited is not a miss: the next one answers,
and an ISBN neither knows comes back with nulls, so the sheet's own cell stays as the seller wrote
it.

The endpoint has a budget of its own — twenty calls per ten minutes per account, which is twelve
hundred books — because every call spends Google's anonymous quota for the whole server. A page that
goes over it says so in the seller's language and keeps the sheet's own values; the preview and the
import still work.

## /plans is gone

The plans page, its Arabic copy, its request dialog and the dictionary lines that sold plans are
deleted, and the route is out of the translated-route list. Nothing linked to it any more: the page
had already been marked "not indexed" because a plan could not be bought. The plan tables, the data
in them and the console's own plan panel are untouched — an administrator can still put a shop on a
plan.

Two pieces of copy changed with it. `/about` said that bookstore subscriptions and promoted listings
were separate services, which described something the site no longer offers; it now says plainly
that listing is free, nobody pays to have a book shown, and nothing on the site changes a book's
price. And the same page said support answers on weekdays, which is not true: it answers around the
clock, every day.

## A new account is shown the guide, once

Confirming your address is the moment the account becomes usable, and it was also the moment
nothing told you what the site does. Now the bell gets one `WELCOME` row at that moment: "One minute
on what you can do here: sell a book, buy one, or swap one you've finished", with its button
reading "How to use Azbakeya" and opening `/guide`.

It is in-app only, with no push: a brand-new account has just confirmed an address on the phone it
registered from, and a push at that moment is noise where a row in the bell is a place to go.

It goes out once, and the claim is what makes it once: the first confirmation owns the row, and a
second link requested and spent, a re-confirm, or any later sign-in gets nothing. It is not written
at registration, because an account that never confirms is not an account anybody can use.

The email that already went out on confirmation is unchanged: one action, list a book.

## One bug found on the way

`/api/auth/me` and `/api/auth/session` built their answer from the session's claims, and the claims
carry no Instagram. The profile form therefore loaded the field empty and saved it back empty, so
any Save on the profile cleared a seller's Instagram link. Both endpoints now read the account row,
which is where the profile's links live.

## What has not been run on this branch

Two gates were not run here, and both must pass before this branch is merged or deployed.

- `eslint` and `next build` (the frontend). The sandbox could not finish `npm ci`: eight attempts
  were each cut off at the run's own time limit, and `node_modules` never got as far as `next` and
  `eslint`. Nothing about the code is known to be wrong - the two build guards that do run without
  dependencies are green (`check-dictionary-keys`, `check-locale-links`) and every changed file
  parses - but the linter and the compiler have not seen it. Run, from `azbakeya-frontend`:

      npm ci && npm run lint && npm run build

- The two migrations (`038_profile_platform_links.sql`, `039_new_listing_preference.sql`) have not
  run against a real Postgres, and the integration suite needs a database that this environment
  does not have. The deploy applies the migrations; a staging run before production is worth it.

Everything else is green: `dotnet build` with no warnings or errors, and 406 of 406 unit tests.

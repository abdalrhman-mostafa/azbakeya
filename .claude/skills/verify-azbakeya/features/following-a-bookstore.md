# Following a bookstore

A reader follows a shop and comes back to it without hunting for it. The button is on the shop's own
page; the count of followers is the shop's.

## Sub-features

- `follow-follow` follows a shop from its page.
- `follow-unfollow` stops following it again.
- `follow-signin` sends a signed-out visitor to sign in and back to the same page.
- `follow-count` shows the number of followers in the shop's own words, in both languages.
- `follow-new-book` tells the followers when the shop publishes a book, and only them.
- `follow-new-books-batch` tells them once about an import, not once per book.

## How to get to it (user POV)

- Open a shop from `/browse?sellerType=Bookstore` or from a book page's seller card, at
  `/sellers/<id>` (Arabic) or `/en/sellers/<id>` (English).
- The button sits with the shop's name: `Follow` / `تابع`, and `Following` / `تتابع` once pressed.

## Driving it with control

Preconditions:

- A signed-in reader for the two writing journeys; the count and the sign-in pill read without an
  account.
- A shop that exists in the catalogue (the seeded sellers are bookstores).

- **Follow and stop.** Open the shop, press `Follow`, read the button: it must say `Following` and
  the follower count must go up by one. Press it again: `Follow`, and the count back down.
- **Signed out.** Open the same page with no session: the button must be the sign-in pill from
  `follow.signIn`, and pressing it must land on `/login` with `next` pointing back at the shop.
- **The count's words.** In Arabic the count is a plural form, not a number with a noun glued on:
  the strings are `follow.one`, `follow.two`, `follow.few`, `follow.many`, `follow.none`. A journey
  that asserts on digits alone passes while the Arabic reads wrong.

- **A new book reaches the followers.** Follow a shop with an account that has the bell on, then
  publish a book from another account that sells in that shop: the follower's bell gets one
  `NEW_LISTING` row naming the shop and the book, and pressing it opens the book. A reader who does
  not follow the shop gets nothing, and the seller gets nothing about their own book.
- **A draft is not a publication.** Create a listing and stop before publishing it: no notification
  goes out. Publish it: exactly one, not two.
- **A sheet is one notice.** Import a sheet of several books: the followers get one `NEW_LISTINGS`
  row that says how many, and pressing it opens the shop. Not one row per book.
- **The switch is the reader's.** Turn off "New books from shops you follow" on My profile, publish
  another book from that shop: the bell stays empty for that reader, and the push does not arrive.
  Messages and reservations still reach them.
- **The copy is both languages.** The row carries `title_ar`/`body_ar` and `title_en`/`body_en`, and
  the reader's own language decides which one the page shows.

## Where it lives

- `azbakeya-frontend/src/components/FollowStore.tsx`: the button, the pill and the count.
- `azbakeya-frontend/src/components/Storefront.tsx`: the shop page that mounts it.
- `azbakeya-backend`: `BookstoreFollowTests.cs` holds the API side.
- `azbakeya-backend/src/Azbakeya.Infrastructure/Notify/FollowerNotices.cs`: who is told, once per
  shop, and the two notice types.
- `azbakeya-backend/Modules/Azbakeya.Modules.Catalog/CatalogEndpoints.cs`: the publish transition
  that raises it; `BulkImportService.cs`: the one notice an import raises.
- `azbakeya-frontend/src/components/notifications-store.tsx`: where a `NEW_LISTING` and a
  `NEW_LISTINGS` row take the reader.

## Gotchas

- The button's two states are two different strings (`follow.button` and `follow.following`); match
  the state, not the word "follow".
- Following is per account, so a journey that follows twice from the same session tests the toggle,
  not the count.
- The shop page has a `store.directions` line in Egyptian Arabic by the owner's decision; leave it.

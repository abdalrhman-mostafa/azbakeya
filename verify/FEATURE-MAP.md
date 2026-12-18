# Azbakeya feature map

The user-facing surface of the site, how to reach it, and what proves it works. Routes are
Next.js pages under `azbakeya-frontend/src/app`; every one of them reads the API through the
`/api/*` rewrite, so a broken API shows up as an empty or 500 page.

| # | Feature | Route | Proof of working | In the harness |
| --- | --- | --- | --- | --- |
| 1 | Home | `/` | Hero, recently listed cards, exchange shelf, bookstore cards; no console errors | yes |
| 2 | Browse, filters, sort, view, search | `/browse` | Card count changes with a genre, SEE MORE reveals more genres, sort reorders, LIST/GRID both render, a title search returns that title | yes (filters, sort, search) |
| 3 | Listing detail | `/books/<id>` | Title, price, condition, seller with a real place, gallery plates, contact button | yes |
| 4 | Contact seller dialog | listing page | Thread option (or sign-in link), WhatsApp and Facebook when the seller has them | yes |
| 5 | Report a listing | listing page | "Report filed" after sending | yes |
| 6 | Register | `/register` | Inline errors on an empty submit; a valid signup lands signed in; district list loads after a governorate | yes |
| 7 | Sign in / out | `/login` | Wrong password says so; right password lands on the dashboard; the account menu signs out | yes |
| 8 | Forgot password | `/forgot-password` | Same confirmation for a known and an unknown address | yes |
| 9 | Email verification notice | `/verify-email` | Explains the link; resend is rate limited | by hand |
| 10 | Google sign-in | `/login` | With no Google keys the routes answer 503 and the button says so | by hand |
| 11 | Sell a book | `/sell` | Empty publish shows the summary and focuses Title; ISBN lookup fills the book; two photos upload and show on the listing; publish opens the listing | yes |
| 12 | Edit a listing | `/sell?id=<id>` | Form loads the listing, PATCHes, "Changes saved", the listing shows the new price; a non-owner gets no form | yes |
| 13 | Drafts | `/sell`, `/dashboard` | Save Draft, then PUBLISH from the dashboard | by hand |
| 14 | Bulk sheet import | `/sell/bulk` | Template downloads; a good sheet previews with per-row verdicts and imports; a bad row names its fault and blocks the import | yes |
| 15 | Add from a photo | `/sell/photo` | With no vision key the page says the reader is not configured; nothing is created | yes |
| 16 | My listings dashboard | `/dashboard` | Statuses, EDIT/VIEW, MARK RESERVED, MARK SOLD, HIDE, DELETE, exchanges pill | yes (reserved) |
| 17 | Store profile | `/dashboard/store` | A bookstore sees its store and branches; an individual is told why the page is not theirs | yes |
| 18 | Seller profile | `/sellers/<id>` | Store name, real district and governorate, joined date, branches, stock; an unknown id answers 404 | yes |
| 19 | Favourites | `/favorites` | Heart on a listing, the card appears here, unhearting removes it | yes |
| 20 | Messages | `/messages` | Thread list with unread counts; a sent message appears in the thread | yes |
| 21 | Exchanges | `/exchanges` | Propose from a listing; All/Incoming/Outgoing; Accept, Reject, Cancel, Mark as completed | propose (yes), accept/reject by hand |
| 22 | Notifications | `/notifications` | Unread count, MARK ALL AS READ | yes |
| 23 | Profile | `/profile` | Details and contact channels save | by hand |
| 24 | Moderation | `/admin` | A non-admin is told the console is for admins | yes |
| 25 | 404 and error pages | any unknown route | 404 with a way back | yes |
| 26 | Mobile layout | every route at 390px | No horizontal overflow; nav collapses into a menu | yes (`RUN=mobile`) |

## Preconditions the seed provides

Signed-in pages need an account; `/sell/bulk`, `/sell/photo`, `/dashboard`, `/profile` and
`/admin` redirect a guest to `/login`. Exchangeable stock (`listingType` `EXCHANGE` or
`BOTH`) exists in the seed; a `SALE` listing has no "Propose an Exchange" button, which is
correct, not a bug.

## Gotchas found while mapping this

- A guest's pages make three requests that answer 401 (`/api/auth/me`, `/api/favorites`,
  `/api/notifications`). That is the session probe, and it is why the harness ignores those
  three for anonymous journeys and nothing else.
- The bulk sheet has 14 columns, `page_count` before `cover_url`. A row one column short
  shifts every later value, and the preview blames the governorate and the cover. Build
  sheets from the downloaded template.
- The integration tests expect PostgreSQL on port 5433, not 5432.

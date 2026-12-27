# Azbakeya — Google Analytics 4, and the sentence that says so

The site now reports to GA4 (`G-LKCY6F0FVJ`, the azbakeya.com stream), in both languages, and counts
a page view on every client-side navigation rather than only the first document. Four events go with
it. Nothing about the sign-in flow, the API or the deploy changes.

## The tag

`src/components/Analytics.tsx` already owned GoatCounter; it now owns both trackers, and
`src/lib/analytics.ts` owns the rule that decides whether a visit is counted at all. That rule is the
one GoatCounter has always used: the real domain, never an admin page, never a browser driven by
automation. Our own verification journeys run in a real Chrome against the live site, so keeping that
gate is what stops them from being counted as readers.

GA4's own first-load page view is switched off (`send_page_view: false`) and replaced by an event on
every pathname change, because the site is a single-page app: the reader moves from the home page to
a book without a document load, and a tag that only counted the first document would report one view
for a whole visit.

Two details cost real time and are worth keeping:

- The queue has to be the `arguments` object, the way the official snippet pushes it. Pushed as an
  array, gtag.js loaded, created no client id, set no cookie and sent nothing at all.
- An event sent in the same tick as the tag finishing its download is dropped: the page view arrived
  and the event beside it did not. Events now wait in `pending` and are sent when gtag.js pushes
  `gtm.load` into its own queue, or a second and a half later if that signal never comes.

The CSP in `next.config.ts` names the two hosts the tag needs (`www.googletagmanager.com` for the
script, `*.google-analytics.com` and `*.analytics.google.com` for the collector) and nothing else.

## The events

| event | where | what it carries |
| --- | --- | --- |
| `page_view` | every navigation, both languages | the address, the path with the query, the title |
| `book_view` | the book page, both languages | `listing_id` |
| `search` | the catalogue and a shop's own search | `search_term`, `results`, `where` (`catalogue` / `shop`) |
| `contact_seller_click` | the contact sheet on a listing | `channel` (`whatsapp` / `facebook` / `instagram` / `azbakeya`), `listing_id` |
| `listing_published` | the sell form, after the API has said the listing is live | `listing_id` |

A search counts once per visit: paging through the same results is the same search. No event carries
a phone number, the words of a message, or anything else that belongs to a person.

There is no `call` channel to report: the contact sheet offers WhatsApp, Facebook, Instagram and the
site's own thread, and no `tel:` link exists.

## The privacy policy

One line under the existing privacy section, in both languages (`/about#privacy`, `/en/about#privacy`):
the site uses Google Analytics cookies to see which pages get visited, and that data is not sold.

## Search Console

`src/app/layout.tsx` prints a `google-site-verification` tag when `GOOGLE_SITE_VERIFICATION` is set on
the host, and prints nothing when it is empty. `compose.prod.yml` passes the variable through with an
empty default, so a token in `.env` appears on the next page load with no rebuild.

## What is verified

Against a local production build with the collector's requests answered locally (so nothing reached
Google from the test machine), in a real Chrome driven over CDP so the automation gate stays off:

- the tag loads, sets `_ga` and `_ga_LKCY6F0FVJ`;
- a page view is sent on the first load and on a client-side navigation, in Arabic and in English;
- the book page sends `ep.listing_id`, both languages;
- the catalogue search and the shop search send `ep.search_term`, `ep.where` and the count.

Not exercised: `contact_seller_click` (the sheet needs a signed-in session) and `listing_published`
(needs an account and a real publication).

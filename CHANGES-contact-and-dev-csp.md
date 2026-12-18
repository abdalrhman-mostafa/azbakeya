# Contacting a seller, and the CSP that broke the dev server

Two changes, both about reaching a seller: one fixes a regression the security work introduced,
the other gives the site its own channel next to WhatsApp and Facebook.

## 1. The development CSP allows `eval`; production still does not

The security pass added a Content-Security-Policy in `next.config.ts` with
`script-src 'self' 'unsafe-inline'`. That is right for the built site and wrong for `next dev`:
React's development build reconstructs callstacks with `eval`, so every page threw
"eval() is not supported in this environment. If this page was served with a
`Content-Security-Policy` header, make sure that `unsafe-eval` is included", and the page never
hydrated.

The policy is now built per environment: the dev server's `script-src` adds `'unsafe-eval'`, the
production policy is byte for byte what it was. Nothing else in the policy moved, and production
was not loosened to fix development. Checked on the running servers rather than in the file:

- `next dev`: `script-src 'self' 'unsafe-inline' 'unsafe-eval'`, no eval error in the console, and
  the dialogs open, which they cannot do without hydration.
- `next start` on the production build: `script-src 'self' 'unsafe-inline'`, hydration works.

## 2. "Message on Azbakeya" is always there, not only as a fallback

The contact dialog used to offer the on-site thread only when a seller had set neither a WhatsApp
number nor a Facebook page, as a last resort. It is now a channel in its own right, listed first:

| Buyer's state | What the dialog offers |
| --- | --- |
| signed in, someone else's listing | Message on Azbakeya, then WhatsApp, then Facebook, whichever the seller has set |
| signed in, seller has neither | the same on-site row, with one line saying the message goes through Azbakeya |
| signed out | "Sign in to message on Azbakeya", linking to `/login?next=/books/{id}`, plus the external channels |
| your own listing | no on-site row at all, and a line saying buyers reach you through your profile |

The thread is the messaging that already existed. `POST /api/chat/conversations` opens (or returns)
the conversation for that listing, so the seller sees which book it is about, and the first message
carries the same words the WhatsApp button pre-fills: the book, the price, and the question. That
first message is written only into an empty thread, so opening the dialog twice cannot post the same
sentence twice.

Two bugs came out of the way and are fixed with it:

- The dialog read `started.id` from the response, but the API returns `conversationId`, so a buyer
  landed on an unfiltered `/messages` instead of the thread. It now uses the id the API sends.
- `/messages?c={id}` was in the link but the page ignored the parameter. `MessagesClient` now opens
  that thread, marks it read, and falls back to the first conversation when the id is not one of
  the buyer's.

## What was checked

Lint (0 errors, the same 12 pre-existing warnings), `tsc --noEmit`, and `next build` all pass. The
dialog states were opened in Chrome against a local stand-in for the API: seller with both
channels, seller with neither, signed out, own listing, and 390px wide. The on-site row was clicked
end to end and the API log shows the conversation POST followed by the one message POST carrying
"Clean Code" and "180 EGP"; a second click on an existing thread posts the conversation and no
message.

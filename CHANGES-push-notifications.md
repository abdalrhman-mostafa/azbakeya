# Azbakeya — a notification now reaches a closed tab

Before this, the bell only rang while somebody was looking at the site: the counters were polled
every thirty seconds and a phone with the tab closed learned nothing. Web Push closes that gap. The
service worker, the subscription, the sender and the switches are all here; what is not proven is a
real delivery, which needs HTTPS and a live push service (see "What is verified" at the end).

## The browser side

`public/sw.js` is a service worker with one job. A push arrives, and it shows a notification with the
title, the body and the link the API chose. An empty or unreadable payload falls back to "فيه حاجة
جديدة مستنياك" and the notifications page, because a notification with no words is worse than a plain
one. A click focuses a tab already on that page, sends a tab that is on another page of the site to
it, and opens a window only when there is no tab at all.

The subscription is made in `src/lib/push.ts` and offered by `PushOptIn`, a single row under the
notification list. Nothing asks for permission on page load: the browser blocks that, and it is
rude. The row appears only when the account's push switch is on and the browser has not been asked
yet; a browser that already said no gets one sentence about where to undo it; a device that is
subscribed gets the way out, which unsubscribes and deletes the row at the API.

## The server side

`WebPushSender` posts one message to one endpoint, VAPID-signed and sealed to the subscription's
keys. `PushNotifier` decides whether anyone should be told: it reads the recipient's own push switch
fresh for every notice, loads their WEB subscriptions, picks the words and the path prefix from the
account's language, and deletes a subscription the push service reports as gone (404/410).

The library is **Lib.Net.Http.WebPush 3.3.1**. It implements RFC 8291 (aes128gcm) and RFC 8292
(VAPID), it is MIT, and on net10.0 it resolves to a dependency graph with no BouncyCastle and no
Newtonsoft.Json: its only dependency, Lib.Net.Http.EncryptedContentEncoding 2.1.1, uses the
platform's own crypto through its netstandard2.1 asset. The alternative, WebPush 1.0.13, is the more
downloaded package and was published more recently, but it drags Portable.BouncyCastle 1.8.1.3 (last
released in 2020) and Newtonsoft.Json into a net10 application, and a crypto dependency nobody
maintains is not a good thing to add to a site that holds people's messages.

## Where it is wired

Push is its own switch, independent of the in-app list: wanting a push and no list is a real
preference and gets a push. It is sent after the transaction that wrote the row has committed, from
the same places the rows are written: a message in `ChatRepository.AddMessageAsync`, and a proposal
created, accepted or completed in `ExchangeRepository`. It does not go through the outbox: the worker
has no handler for an event type it does not know and marks it SKIPPED, so a new type there would
deliver nothing and look like it worked.

A push never fails the action that caused it. A push service that is down, slow, or holding a dead
subscription is logged and dropped; the message was already sent and the row was already written.

## The switches have a screen

`/profile` (and `/ar/profile`) now carries a Notifications section with the push and email switches,
saved through the preferences endpoint that has stored them since the table was written. The two
switches the screen does not show are read first and sent back untouched, so opening the page cannot
quietly change the in-app list or the WhatsApp setting.

## One route had to change

`DELETE /api/notifications/push-tokens/{token}` could not receive a web push subscription: the token
is a JSON document whose endpoint URL contains slashes, and a plain route parameter stops matching at
the first one. It is now `{**token}`, which matches the same URL for a token without slashes and
accepts a subscription as well.

## What is verified, and what is not

Verified: the backend builds and its unit tests pass, including thirteen that cover the subscription
parser and the notifier's decisions (language, the `/en` prefix, push off, a native token, a dead
subscription, a push service that throws). The VAPID pair is configuration and the site runs with no
keys configured.

Not verified: a real push landing on a real browser. That needs an HTTPS origin and a live push
service (FCM, Mozilla autopush), and this branch was built and tested without either. The frontend
build could not be run in the environment this was written in, so `next build` and `tsc` have not
confirmed the new components; the code was written against the existing types and conventions.

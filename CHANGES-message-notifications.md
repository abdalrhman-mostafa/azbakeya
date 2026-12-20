# Azbakeya — a message now tells someone

One commit. Before it, sending a message wrote the row and moved a counter inside the thread, and
nothing else: the notifications table was fed by exchange events only. A buyer could write and the
seller would never be told, and the only way to find out was to open the messages page.

What changed, and what a person actually sees.

## The bell rings

Sending a message now writes a notification for the recipient, inside the same transaction as the
message: type `MESSAGE`, entity `conversation` with the conversation id, and the latest line as the
body. It goes through the existing notification writer, so the recipient's in-app preference is
honoured exactly as it already was for exchange events — a missing preferences row means on.

It coalesces. Ten messages in one conversation leave one unread row, refreshed in place, rather than
ten rows burying everything else. The refresh happens after the statement that updates the
conversation row, which holds that row's lock, so two messages arriving at once cannot both miss the
unread row and both insert one.

## Reading the thread clears the bell

Opening a thread already zeroed the unread counter. It now also marks that conversation's
notification read, in the same transaction, so the badge and the thread can never disagree about
whether something is waiting.

## The nav has a messages badge

`GET /api/chat/unread` returns two numbers for the signed-in person — threads with something unread,
and messages waiting — in one indexed read over their own conversations. The Messages icon in the
nav carries the message count, with the same badge the bell uses, and the mobile menu and account
menu show it in the label.

## It refreshes on its own

The site is a set of server-rendered pages, so nothing pushes. The notifications provider now polls
both counters every thirty seconds, on window focus, and when a hidden tab becomes visible again; it
stays quiet while the tab is hidden. That single timer feeds the bell and the messages badge, so the
two can never drift apart, and it also fixes the bell being stale for exchange proposals.

While a thread is open and the tab is visible, the thread polls its own messages every ten seconds
and appends anything new. A reply that arrives while someone is looking at the conversation now
appears in it, instead of waiting for the next navigation.

## What this is not

Not push. Nothing reaches a phone or a closed tab: that needs FCM/APNs, which the site still has no
provider for, or Web Push with a service worker, which is the cheaper next step. In-app first.

No schema change. The coalescing is an update-then-insert in the existing table.

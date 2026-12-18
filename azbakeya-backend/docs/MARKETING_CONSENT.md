# Marketing and communication consent

**Draft. Not reviewed by counsel.**

## What exists in code

- `notifications.preferences` holds four switches per user: in-app, push, email and WhatsApp alerts.
  WhatsApp defaults to **off**; the other three default to **on**. **Implemented.**
- In-app notifications are only written when the recipient's in-app preference allows it, checked at
  the moment the notification is created. **Implemented.**
- Users can read and change their preferences at `GET`/`PUT /api/notifications/preferences`.
  **Implemented.**
- Push device tokens can be registered and removed. **Implemented**, though no push provider exists,
  so nothing is ever sent.

## What does not exist

- No consent record: no timestamp, no source, no version of the wording the user agreed to. A boolean
  is not a consent record.
- No unsubscribe link in any message, because no marketing message is ever sent.
- No separation between transactional messages (an exchange was accepted) and marketing messages
  (new books in your genre). Today everything is transactional and in-app.
- No double opt-in for email.

## Rules the implementation should follow once sending exists

1. Transactional messages about a user's own activity may be sent on the basis of the contract; they
   still honour the channel switch.
2. Marketing messages require a separate, recorded, affirmative opt-in, per channel, with the wording
   and the timestamp stored.
3. WhatsApp is the strictest channel: Meta's business messaging rules require an approved template
   and an opt-in recorded before the first message. A boolean column will not satisfy that.
4. Every marketing message needs a working one-click opt-out that takes effect immediately.

## Operational today

Since nothing is sent, the honest statement is: no marketing messages are sent by this system, and
the preference screen is the only control a user has. If a human sends a newsletter by hand, that is
outside the product and needs its own consent basis.

## Counsel questions

1. Does Egyptian law require prior consent for email and SMS marketing, and in what form?
2. What must the privacy notice say about profiling (for example, recommending books by genre)?
3. How long must a consent record be kept after a user withdraws it, to prove the earlier messages
   were lawful?

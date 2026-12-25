# Listing detail and contact

A book's own page: the title, the price the seller set, the condition, the place, and the way to reach the seller.

## Sub-features

- `listing-open` shows the listing's title, price, condition and place.
- `listing-contact` opens the contact path and offers a way to reach the seller.
- `listing-share` offers WhatsApp, Facebook and a copied message.
- `listing-unknown` answers 404 for an id that does not exist.

## How to get to it (user POV)

- Choose any card in the catalogue, or go to `/books/<id>` (Arabic) or `/en/books/<id>` (English).
- Press `Contact Seller` / `تواصل مع صاحب الكتاب`.
- Press one of the share buttons under `Share this book`.

## Driving it with control

Preconditions:

- `control doctor` reports a reachable stack; this feature only reads.
- The catalogue holds at least one active listing.

- **Open a listing.** Run `control run listing-detail --lang both --width both`. The journey takes the first listing from the API and opens its page in the language under test.
- **Check the title.** The page text must contain the listing's title. Compare with whitespace collapsed: the API keeps a double space a seller typed and the page does not.
- **Press contact.** The journey presses the contact button by its name in the running language (`Contact Seller` / `تواصل مع صاحب الكتاب`), then reads the dialog.
- **Check the dialog.** It must offer a way in: for a signed-in reader the message and share buttons, and for a signed-out visitor the sign-in button whose label is `Sign in` / `تسجيل الدخول`, followed by the note that signing in keeps sellers clear of spam. The dialog is `contact.signIn` now, not the old `listing.signInToMessage`; the harness matches both because the copy has changed once already. An empty panel, or a button that leads nowhere, fails the journey.

## Gotchas

- The contact button's label differs by language; a journey that hardcodes `Contact Seller` proves only the English page. Take the label from `SAY.contactSeller` and the dialog's promise from `SAY.contactDialog`.
- The dialog's first line is the seller's name, so a check that only reads the first 90 characters sees the name and the no-payment note before it sees the message button. Match the whole dialog text.
- The seller card falls back to the listing's governorate when a seller set no district. That is a note, not a failure.
- Titles with doubled spaces, or Arabic titles with tatweel, are stored as typed. Assert on what the page renders.
- An unknown id must answer 404, not a blank page: that is `language-and-404`'s job, not this one's.

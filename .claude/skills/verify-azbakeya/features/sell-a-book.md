# Sell a book

A seller publishes a listing with a photo, and can edit it afterwards. This feature **writes**, so it runs against a local stack and never against the live site.

## Sub-features

- `sell-publish` publishes a listing from the form.
- `sell-photo` attaches a photo through the real upload path.
- `sell-edit` edits a published listing.
- `sell-owner` refuses an edit from anyone but the owner.
- `sell-draft` keeps an unfinished listing as a draft.

## How to get to it (user POV)

- Sign in as a seller, then choose `Sell a Book` in the header (`/sell`, `/en/sell`).
- Fill the three steps and press Publish.
- Open `My listings` and edit the listing you just made.

## Driving it with control

Preconditions:

- A local stack built by `control launch`, with the seeder run, so `nour.hassan@azbakeya.test` exists.
- `control doctor` reports that stack answering on `http://localhost:3000`.
- The stack is disposable: this feature creates rows.

- **Publish.** Run `control run sell-a-book --stack local --lang both --width both`. The journey signs in as the seeded seller, creates a listing through the form, and confirms it appears in `My listings`.
- **Edit.** The same journey edits the listing it created and checks the change is visible from the catalogue, not only on the edit form.
- **Photo.** The photo journey drives the upload path the browser uses and confirms the stored object comes back through `/api/uploads/...`.
- **Ownership.** A second seeded seller must be refused the edit.

## Gotchas

- Never point this at `azbakeya.com`: `control run` refuses, and it is right to.
- The seeded accounts and their password exist only on a stack the seeder built; the live site has no such accounts.
- A listing's photo is uploaded through the API with a one-time token, not straight to the bucket. A test that PUTs to the bucket proves nothing about the app.
- The list of what this feature proves is only as good as the seed data: if a precondition is missing, the journey reports a failure and the reason belongs here.

# Azbakeya verification map

This directory is the maintained source for proving the user-facing behaviour of Azbakeya. Read the index before driving the site, then use the matching feature file as the recipe.

## Baseline preconditions

- Read-only features run against `https://azbakeya.com`; writing features run against a stack this run started (`control launch`).
- Arabic is the site at its bare address (`/`, `/browse`, `/books/<id>`); English lives under `/en`. Every mapped journey runs in both.
- Widths are 1440×900 (`desktop`) and 390×844 (`mobile`).
- `control doctor` must report the commit you are proving and a reachable stack. Never drive an instance this run did not start, and never point a writing journey at the live site.
- The seeded sellers (`nour.hassan@azbakeya.test`, `karim.mostafa@azbakeya.test`) exist only on a locally built stack.

## Driving conventions

- Start every journey from the baseline state unless its preconditions say otherwise.
- Prefer the harness's own journeys over new scripts: they press the buttons a person presses and read the page a person reads.
- Prefer ARIA roles and accessible names over CSS selectors and DOM position.
- Treat every command as literal. Keep quoted names and flags unchanged.
- One command: `control run <feature>`; one exit code; non-zero means not verified.

## Proof and skip reporting

- Capture the action and the resulting state, not only the final screen.
- Screenshots land in `verify/artifacts/<timestamp>/`; a failed journey's screenshot is copied there so cleanup cannot eat it.
- Mutation proof includes a second, user-facing view of the stored value.
- A journey that recorded a console error or a failed request is a failure even when its own checks passed.
- Report an unreachable path with the attempted command and the unmet precondition; never report a skipped entry point as verified through another one.

## Features

- [Home shelf](./home-shelf.md) — the recently-listed rail: drag, snap, arrows, caption.
- [Browse, search and filters](./browse-search-filters.md) — the catalogue, a genre filter, a text search.
- [Listing detail and contact](./listing-detail.md) — a book page and the way to reach its seller.
- [Language and unknown routes](./language-and-404.md) — the switch between Arabic and English, and what a missing page does at both widths.
- [Sell a book](./sell-a-book.md) — publishing a listing with a photo, and editing it afterwards (writes: local stack only).
- [Reservations](./reservations.md) — holding a book for twelve hours, the seller's two answers, and the cap (writes: local stack only).
- [Following a bookstore](./following-a-bookstore.md) — following a shop from its page, and the count in the shop's words (writes: local stack only).

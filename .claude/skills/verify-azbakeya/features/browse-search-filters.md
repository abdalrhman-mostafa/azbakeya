# Browse, search and filters

The catalogue at `/browse` (Arabic) and `/en/browse` (English): a reader narrows it by genre and searches by title, author or ISBN, and the count on screen agrees with what the catalogue holds.

## Sub-features

- `browse-list` lists active listings with price, condition and place.
- `browse-genre` filters by a genre chip and the address carries the choice.
- `browse-search` searches by text and returns matching listings.
- `browse-empty` shows a real empty state for a query with no matches.
- `browse-sort` orders by newest or price, in both directions.

## How to get to it (user POV)

- Choose `Browse Books` in the header, or go to `/browse` / `/en/browse`.
- Choose a genre chip in the filter column (desktop) or in the filter drawer (phone).
- Type in the search field and press Enter.
- Choose a sort order from the `Sort` control.

## Driving it with control

Preconditions:

- `control doctor` reports a reachable stack; this feature only reads.
- The catalogue holds at least one genre with listings.

- **Read the chips.** Run `control run browse-search-filters --lang both --width both`. The journey collects the genre chips, which are uppercase Latin on the English catalogue and Arabic on the Arabic one.
- **Apply a genre.** The journey opens `<browse>?genre=<English genre name>`. The page must show at least one card, and the chip's own count must equal the total the API reports for that genre.
- **Search.** Fill the search field with `1984` and press Enter. The page must contain `1984` in its results.
- **Compare counts.** The chip says a number; the API says a number; they must agree, or the journey records the disagreement.

## Gotchas

- The address carries the genre's **English** name even on the Arabic catalogue, so an Arabic chip has to be translated through `/api/genres` before it can be put in a URL.
- A page shows eight cards. The count that proves a filter is the catalogue total for the genre, not the number of cards on screen.
- The chip exists twice in the DOM at phone width: once in the closed drawer and once in the open one. A script that clicks the first match clicks an invisible element and waits forever.
- Searching for a word from the middle of a title works; searching for `%` returns nothing by design, because it is a character and not a wildcard.

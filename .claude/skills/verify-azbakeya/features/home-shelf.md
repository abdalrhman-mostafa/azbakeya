# Home shelf

The home page's recently-listed rail: a reader drags it sideways, it settles on a book, the caption and the arrows follow where it actually is, and the Previous arrow brings it back.

## Sub-features

- `shelf-drag` moves the rail in the direction of the drag.
- `shelf-snap` settles on a slide boundary rather than between two books.
- `shelf-caption` names the book the rail has settled on.
- `shelf-arrows` enables Previous only once the rail has moved, and brings it back.
- `shelf-tap` opens the book under the finger, and a drag does not count as a tap.

## How to get to it (user POV)

- The rail sits below the hero on the home page, at `/` in Arabic and `/en` in English.
- Drag it with a mouse, or swipe it on a phone: the rail is the rail at every width, with the caption row and its arrows under it on a phone too. The two-column grid the review-batch merge put on phones was removed again on the owner's instruction, so a phone shows the same rail as a desk.
- Press the arrow buttons under the rail, or use the arrow keys while the rail has focus.

## Driving it with control

Preconditions:

- `control doctor` reports a reachable stack (this feature only reads, so the live site is fine).
- The catalogue holds more than one screenful of listings, which the seeded and live catalogues both do.

- **Drag it.** Run `control run home-shelf --lang both --width both`. The journey presses the pointer at 70% of the rail's width and drags left by 12 steps of 26px.
- **Check the direction.** English must end with a larger `scrollLeft` than it started with, Arabic with a smaller one, because the Arabic rail counts backwards from the right edge.
- **Check the snap.** The settled `scrollLeft` must be within 4px of a whole number of slide widths.
- **Check the caption.** The caption under the rail must change from the one it started with.
- **Check the arrows.** Previous must be disabled at the start, enabled after the drag, and must bring the rail back.
- **Check the tap.** A plain click on a cover opens that book; a drag must not navigate at all.

## Gotchas

- The rail is a native scroller in both languages now. An earlier English path used a drag engine that never moved it, and a journey that reads a slide's CSS transform instead of `scrollLeft` will report a working rail as dead.
- The rail animates and snaps. Read `scrollLeft` until two reads 250ms apart agree; a fixed sleep will catch it mid-flight.
- The arrows are named differently in each language ("Previous books" / "الكتب السابقة"), which is why the journey takes its labels from the language it is running.
- At 390 the rail shows two books at a time; a drag of one slide moves the caption by one, not by a page.

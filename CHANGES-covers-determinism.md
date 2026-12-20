# Covers: one book, one cover

## What was wrong

A cover is a fact about a printed book, but the site was treating it as something to re-decide.

1. **The chain substituted a source on a timeout.** Open Library was asked first with a 2.5s budget;
   a slower answer was recorded as "no cover" and the request moved on to Google Books, whose image
   for the same ISBN is a different picture. Measured on the seeded catalogue: Open Library's median
   was 381ms but its tail went to 4.1s, so roughly one cold lookup in twelve was being cut off and
   answered with a different edition's cover. The same ISBN also flipped to the plate: one ISBN
   resolved to no cover in one cold run and to a cover in the next, from identical code.
2. **A failure was cached as an hour-long fact.** `TRANSIENT_MISS_SECONDS` remembered a timeout for
   a minute and `MISS_SECONDS` an hour, so the answer a page saw depended on which minute it loaded.
3. **The card fell back to a title search even when it had an ISBN.** On any 404, `BookCover` asked
   `/covers/search`, which picks a *different* cover record from Open Library's search results. For
   five seeded books in a row the ISBN route and the title route returned different images, so a
   slow second on the ISBN route changed the picture on the card.
4. **A blank author matched anything.** `authorMatches` returned true when the listing had no author,
   so "The Alchemist" resolved to *The Alchemist - The Pilgrimage - By the River Piedra I Sat Down
   and Wept*, an omnibus, as its cover.
5. **Google Books volumes with no identifiers were accepted** by the ISBN lookup, which is a cover
   for a book that cannot be shown to be the one asked for.
6. **The cache was process memory.** 400 entries, per process, gone on every restart and every dev
   reload, and it evicted the oldest *inserted* key rather than the least recently used.
7. **Every card downloaded a 1200px image.** `md` and `lg` both asked for the 1200px render, so a
   browse page of eight covers was 197KB in the list view and 263KB in the grid.

## What changed

- **The chain stops at the first source that has the book, and it stops when a source fails to
  answer.** A timeout now ends the chain with no answer and nothing is remembered, so the next
  request asks the same first source again and gets the same cover. `UPSTREAM_TIMEOUT_MS` is 5s.
- **A miss is remembered only when an upstream said so**: 404/410, or a Google Books answer whose
  volumes are all for other ISBNs. A transient failure is held in memory for 15s (so one page view
  does not pay twice) and answered with `cache-control: no-store`.
- **The card asks for the title only when the listing has no ISBN.** A listing with an ISBN whose
  cover cannot be fetched shows the plate, which prints the title the seller gave.
- **`authorMatches` requires an author.** No author on the listing means no title-search cover.
- **Google Books volumes without `industryIdentifiers` are rejected** by the ISBN cover lookup.
- **The cache is on disk** (`azbakeya-frontend/src/lib/cover-cache.ts`), under `COVER_CACHE_DIR`
  (default: a directory in the OS temp dir, `covers` volume in `compose.prod.yml`). One file group
  per cover: the decision, the upstream bytes, and each rendered size stamped with the image it came
  from. Eviction is least-recently-used, swept every 200 writes, capped at 4000 entries / 256MB.
- **Three sizes, each about twice the width it is drawn at**: `S` 160px q60 for the 96px rows, `M`
  200px q60 for cards and the grid, `L` 640px q72 for the detail page only. The `<img>` carries
  `width` and `height`.

## Measured, on the same machine, before and after

| | before | after |
| --- | --- | --- |
| browse page, 8 covers, list view | 197KB | **55KB** |
| browse page, 8 covers, grid | 263KB | **77KB** |
| 8 covers cold, wall clock | 298ms | 811-828ms (upstream-bound; the first run pays TLS) |
| 8 covers warm | 42ms | 22-48ms |
| same ISBN, two cold runs | one cover, one plate | identical bytes, both sizes, both runs |
| same ISBN across a restart | re-resolved (520ms) | 129ms first, 5ms after, identical bytes |
| detail page cover | 33KB (1200px) | 33KB (the original; 640px cap only bites on large originals) |

The cold wall-clock difference is Open Library, not the images: the same eight lookups were being
paid either way, and the run that pays TLS and DNS to archive.org is the slow one. The bytes are the
part that changed.

## Verified

`npm test` (29 tests, including the blank-author rule and the omnibus case), `npm run lint` (0
errors), `npx tsc --noEmit`, `npm run build`, and screenshots of `/browse` and a book page at 1440
and 390 against a stub API serving the seeded catalogue's real ISBNs.

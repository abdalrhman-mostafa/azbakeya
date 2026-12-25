# Ordering the catalogue

The browse page's sort control, the values it writes to the address bar, and the contract the API
has to keep for those values to mean anything. Written 25 December 2026, when the control was built
and the API half was paused while ownership of it is settled.

## What the reader chooses

One list, four keys, both directions on each:

| Key | Arabic row | Ascending | Descending |
| --- | --- | --- | --- |
| `recent` | الأحدث | الأقدم أولاً | الأحدث أولاً (default) |
| `price` | السعر | السعر: من الأقل | السعر: من الأعلى |
| `pages` | عدد الصفحات | الصفحات: من الأقل | الصفحات: من الأكثر |
| `published` | تاريخ النشر | تاريخ النشر: الأقدم | تاريخ النشر: الأحدث |

Two arrows sit beside every row, so the key and the order are one press, not two. The button spells
out the order in force rather than showing the key alone, so a sorted list can be told from an
unsorted one without opening anything.

Goodreads is the reference Eyad pointed at. What it offers on a shelf: title, author, cover, average
rating, number of ratings, publication date and year, date added, number of pages, format, votes,
read count, condition, and clicking a column again reverses the order. Adopted: his four keys, both
directions. Dropped: the ratings (nothing on this site is rated), title and author (the search box
does that), format, cover and date added (internal), condition (already a filter).

## The address bar

`?sort=` carries one of: `recent` (or nothing at all, which means the same), `recent-asc`, `price-asc`,
`price-desc`, `pages-asc`, `pages-desc`, `published-asc`, `published-desc`. `oldest` is accepted as a
second spelling of `recent-asc`. An unreadable value is the default order, never an error page.
`src/lib/browse.ts` owns the mapping.

## The contract for the API

`GET /api/listings?sort=` should accept the same eight orders, named the way the API already names
its three: `newest`, `oldest`, `price_asc`, `price_desc`, `pages_asc`, `pages_desc`,
`published_asc`, `published_desc`. `newest`, `price_asc` and `price_desc` are answered today. The
rest are not sent yet, because the API refuses a sort value it does not know with a 400 and that
would cost the reader the whole page; until they are answered, the control asks for `newest`.

The ordering rule, as Eyad stated it:

> ولما بترتب بيرتب بالكتب اللي مضاف ليها كل التفاصيل والكتاب اللي مفيهاش التفاصيل اساسا بتظر تحت في
> الاقتراحات

So a listing that carries its details comes before one that carries only a title, a price and a
photo, and the reader's key and direction order each group. It is a partition, not a tiebreaker: an
expensive complete book outranks a cheaper thin one under a price sort. Thin listings stay in the
same list below the complete ones, in the same order, rather than being hidden.

Promoted shops already come first, and that rule is unchanged: promoted, then complete, then the
reader's order.

### What "complete" means

Against the real data model, the fields a seller actually chooses to fill:

1. `author_text`
2. `description` (not blank)
3. `cover_url`
4. `isbn_13`
5. `publisher`
6. `page_count`
7. `publication_year` (see below: this column does not exist on a listing yet)
8. `edition`

Title, genre, governorate, district, condition, listing type and price are excluded: the schema
already requires them, so they cannot separate one listing from another. A listing with none of the
eight is the "title, price and photo" case Eyad described.

A stored generated column counting the eight (`detail_score`) is the shape that fits the codebase,
the way `cover_plate_tone` is generated from the condition: nothing has to remember to update it.

### The gap in the data model

A listing has no publication year. The only one in the database is `catalog.book_editions.publication_year`,
and the sell form never sends it, so today every listing would sort as null under `published`. The
ISBN lookup already returns `publishedYear` (`src/app/isbn/[isbn]/route.ts`) and the sell form drops
it. Capturing it on the listing, and showing it in the form, is part of the same API work.

## What is built, and what is not

Built, on `feat/browse-sort-list`: the control, the URL state, both languages, keyboard and outside
press, and the in-memory comparator used by the surfaces that already hold a page of listings.

Not built, waiting on the API: the two orderings the API does not answer (`pages`, `published` and
`oldest` fall back to `newest`), and the completeness partition.

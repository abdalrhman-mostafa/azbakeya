# Ordering the catalogue: the contract

**DRAFT FOR SCOPE REVIEW. Not an agreed contract.** The API ownership below is not yet confirmed by
the other side, and the ranking rule is Eyad's decision that Abdalrhman still has to agree to
implement. Nothing here should be read as settled with them.

The browse page's sort control, the values it writes to the address bar, and what the API has to do
for those values to mean anything. Written 25 December 2026 for whoever implements the API half.

**What Eyad settled on 25 December 2026:** Abdalrhman's side owns the sort ordering. Our side owns the
in-page control, and the publication year on a listing and its write path. Nothing in this document
is a request to change the frontend; the control is done and is on `feat/browse-sort-list`.

---

## 1. What the reader chooses

One list, four keys, both directions on each:

| Key | Row in the list | Ascending | Descending |
| --- | --- | --- | --- |
| `recent` | الأحدث | الأقدم أولاً | الأحدث أولاً (the default) |
| `price` | السعر | السعر: من الأقل | السعر: من الأعلى |
| `pages` | عدد الصفحات | الصفحات: من الأقل | الصفحات: من الأكثر |
| `published` | تاريخ النشر | تاريخ النشر: الأقدم | تاريخ النشر: الأحدث |

Two arrows sit beside every row, so the key and the order are one press, not two. The button spells
out the order in force («السعر: من الأقل») rather than the key alone, so a sorted list can be told
from an unsorted one without opening anything. The arrow in force is filled.

Goodreads is the reference Eyad pointed at. What it offers on a shelf: title, author, cover, average
rating, number of ratings, publication date and year, date added, number of pages, format, votes,
read count, condition; clicking a column again reverses the order. Adopted: his four keys, both
directions. Dropped, with the reason: the ratings (nothing on this site is rated), title and author
(the search box does that), format, cover and date added (internal, not reader-facing), condition as
a sort key (it is already a filter, and section 4 excludes it from completeness as well), most viewed
(countable from `catalog.listing_daily_views`, left out to keep the list to four lines on a phone; it
can be added later without changing anything else here).

---

## 2. The address bar (built, on our side)

`?sort=` carries exactly one of these values, and nothing else:

| Value | Means |
| --- | --- |
| *(absent)* or `recent` | newest listings first — the default order |
| `recent-asc`, or its other spelling `oldest` | oldest listings first |
| `price-asc` | cheapest first |
| `price-desc` | dearest first |
| `pages-asc` | fewest pages first |
| `pages-desc` | most pages first |
| `published-asc` | oldest publication first |
| `published-desc` | newest publication first |

An unreadable value in the address bar is the default order, never an error page. The default order
carries no parameter at all, so a clean browse URL stays clean and already-indexed links keep
meaning what they meant. `src/lib/browse.ts` owns this mapping (`parseSort`, `sortParam`).

---

## 3. The API contract

`GET /api/listings?sort=` must accept the same eight orders, named the way the API already names its
three. **Eight orders, not four:** four keys, each with two directions, is eight.

| Address bar | `sort=` for the API | Order | Today |
| --- | --- | --- | --- |
| *(absent)* / `recent` | `newest` (also the API's own default) | `created_at` descending | answered |
| `recent-asc` / `oldest` | `oldest` | `created_at` ascending | new |
| `price-asc` | `price_asc` | `price_egp` ascending | answered |
| `price-desc` | `price_desc` | `price_egp` descending | answered |
| `pages-asc` | `pages_asc` | `page_count` ascending | new |
| `pages-desc` | `pages_desc` | `page_count` descending | new |
| `published-asc` | `published_asc` | `publication_year` ascending | new |
| `published-desc` | `published_desc` | `publication_year` descending | new |

`newest`, `price_asc` and `price_desc` are answered today (`SortOrder` in
`src/Azbakeya.Domain/Catalog/ListingEnums.cs`, applied in
`src/Azbakeya.Infrastructure/Database/ListingRepository.cs`). The other **five are new work**:
`oldest`, `pages_asc`, `pages_desc`, `published_asc`, `published_desc`.

**An unknown value is refused, not guessed.** `TryParseQuery` in
`Modules/Azbakeya.Modules.Catalog/CatalogEndpoints.cs` already answers a sort it does not know with
`Results.ValidationProblem("sort", …)` — a 400 with a field message. Keep that: a value that is not
one of the eight is a client bug, and a silent fallback would hide it. The two layers therefore
differ on purpose: the **address bar falls back** to the default order (a reader can mistype a URL
and should still get a page), the **API refuses** (a caller is code).

`page` and `pageSize` are unchanged, and `total` must stay the count of everything the filters match,
not of what survives the ordering rules below.

### The full ORDER BY

```
order by promoted desc,        -- unchanged: a shop on a live promotion plan comes first
         complete desc,        -- the partition Eyad asked for, section 4
         <key> <direction> nulls last,
         created_at desc,      -- a stable tiebreak, so paging cannot repeat or skip a row
         id asc
```

`nulls last` is not optional and must be written explicitly: PostgreSQL puts nulls **first** under
`desc` by default, which would float every listing with no price, no page count or no publication
year to the top of a descending list. A missing value is not the cheapest price, the longest book or
the newest publication.

`promoted` is the existing expression on `ads.subscriptions`; nothing about it changes. The partition
sits under it, so a promoted shop's books still lead their group.

---

## 4. The completeness partition

Eyad's words, 25 December 2026:

> ولما بترتب بيرتب بالكتب اللي مضاف ليها كل التفاصيل والكتاب اللي مفيهاش التفاصيل اساسا بتظر تحت في
> الاقتراحات

A listing that carries its details comes **before** one that carries only a title, a price and a
photo. The reader's key and direction order **each group**; nothing the reader picks reorders across
the partition. It is a partition, not a tiebreaker.

**A listing is complete when all eight fields below are present, and thin otherwise. There is no
partial credit.** Two groups, not a score: a listing missing one field is thin, exactly like a
listing missing seven.

Worked example, `sort=price_asc`:

| Listing | Fields present | Price | Group | Position |
| --- | --- | --- | --- | --- |
| A | 8 of 8 | 400 EGP | complete | 1st |
| B | 3 of 8 | 20 EGP | thin | 2nd |
| C | 7 of 8 | 90 EGP | thin | 3rd |

The order is **400, then 20, then 90**. A comes first because it is the only complete listing, even
though it is the dearest. Then the thin group, ordered by price: B at 20 before C at 90. C carries
seven of the eight fields and is still thin, so it sits inside the thin group where its price puts
it, not above B. Under `price_desc` the same three come out 400, 90, 20: the complete group first,
then the thin group dearest first.

The rule, written out for the query:

```
order by promoted desc,   -- unchanged: a shop on a live promotion plan comes first
         complete desc,   -- true when all eight fields are present, false otherwise
         price_egp asc nulls last,
         created_at desc,
         id asc
```

A single boolean expression for `complete`, not a count:

```sql
(l.author_text is not null and btrim(l.author_text) <> '')
and (l.description is not null and btrim(l.description) <> '')
and (l.cover_url is not null and btrim(l.cover_url) <> '')
and l.isbn_13 is not null
and (l.publisher is not null and btrim(l.publisher) <> '')
and l.page_count is not null
and l.publication_year is not null
and (l.edition is not null and btrim(l.edition) <> '')
```

One trade-off worth knowing, and it is a judgement rather than a measurement: the binary rule cannot
tell a listing missing one field from a listing missing seven, so a seller who fills seven of the
eight gets no advantage over one who fills none. A graded score would separate them, and it is not
what Eyad asked for.

Thin listings are **not hidden and not moved to another page section**: they continue in the same
list below the complete ones, in the same order, because Eyad said they appear down there among the
suggestions. If a divider between the two groups is wanted later, it is one quiet line in the site's
own voice, and it is a frontend change.

### What "complete" means

The eight fields, against the real data model (`catalog.listings`, migration `001` plus `004`, `005`,
`012`), with the reason each is in or out:

| # | Column | In? | Why |
| --- | --- | --- | --- |
| 1 | `author_text` | in | Optional. A book nobody can find by author is the thin case Eyad described. |
| 2 | `description` | in | Optional. Counted only when it is not blank; `''` is not a description. |
| 3 | `cover_url` | in | Optional. The seller's own photo or the ISBN lookup's cover. |
| 4 | `isbn_13` | in | Optional. The strongest sign the listing came from a real record. |
| 5 | `publisher` | in | Optional. Filled by the ISBN lookup at sell time (migration `004`). |
| 6 | `page_count` | in | Optional. Typed by the seller or filled from the lookup (migration `005`). |
| 7 | `publication_year` | in | Optional — **and does not exist on a listing yet**. See section 5. |
| 8 | `edition` | in | Optional. Typed by the seller (migration `005`). |
| — | `title` | out | Required by the schema. Every listing has one, so it separates nothing. |
| — | `genre_id`, `governorate_id`, `district_id` | out | Required by the schema (`not null`, plus a composite foreign key). Same reason. |
| — | `condition` | out | Required by the schema (`not null` with a check constraint), so every listing has one and it cannot mark a listing as complete or thin. It is also already a filter. **It is not a completeness field in either direction.** |
| — | `listing_type` | out | Required by the schema. |
| — | `price_egp` | out | Required for `SALE` and `BOTH`, and the price is a sort key of its own; counting it would let the sort rank listings by the thing the reader is already sorting on. `EXCHANGE` listings have none. |
| — | `quantity` | out | Not a detail the reader reads; it is stock. |
| — | `whatsapp_number`, `facebook_url` | out | Optional **per listing**, but a listing without its own falls back to the seller's account contact (migration `012`), so the reader still reaches the seller. Counting it would penalise a seller who deliberately uses the account number. |
| — | `branch_id` | out | Optional, and never written today: `NewListing` in the create path never sets it, so it is null on every listing and cannot separate them. If a bookstore listing starts carrying a branch, revisit this line. |
| — | `catalog_no` | out | Assigned by the database to every listing. |
| — | `source_method` | out | How the seller typed it, not what the reader reads. |
| — | `status` | out | Browse already filters to `ACTIVE`. |

Read the `out` rows as one group: everything the schema already requires (title, genre, place,
condition, listing type, price) separates no two listings, and everything else there is either a
number the reader is already sorting on, internal bookkeeping, or a value that is absent on every
listing today. Condition belongs to the first group and to nothing else — it is never a completeness
field, in either column.

---

## 5. The publication year: ours, and now on the listing

**Ownership:** the field and its write path are ours (Eyad, 25 December 2026). Abdalrhman's side owns
the ordering that reads it. Nothing about the column is theirs to change, and nothing about the
`ORDER BY` is ours.

It was a gap and it is closed, on `feat/listing-publication-year`:

- `catalog.listings.publication_year smallint`, nullable, with a check that it is between 1500 and
  2100 or absent (migration `030_listing_publication_year.sql`). An unknown year is not 0 and not
  this year, and a seller who does not know it still lists the book.
- Written on create and update (`CreateListingRequest.PublicationYear`,
  `UpdateListingRequest.PublicationYear`), refused outside the range with a `publicationYear` field
  message, and never cleared by a patch that does not mention it.
- Filled from the ISBN lookup the sell form already performs: `publishedYear` from `/isbn/[isbn]`
  (Google Books / Open Library) and `year` from the catalogue search. It lands in a field the seller
  can see and correct, because the lookup is often wrong about an old Arabic edition and a seller who
  knows the year is the better source.
- Inherited from the edition a listing points at when the request names none, so a listing attached
  to a known edition does not ask the seller for what the catalogue already holds.
- Backfilled for existing rows from `catalog.book_editions` through `book_edition_id`. Verified end
  to end on a database with migrations 001-028 applied: a listing created before the column, attached
  to a 1975 edition, came out with 1975 after the migration, and re-running it changed nothing.

So `published_asc` / `published_desc` now have a column to order by. They are still null for a
listing whose seller gave no year and whose edition has none, which is why `nulls last` matters.

## 6. What is built, and what must not ship yet

Built, on `feat/browse-sort-list` (one commit, branched from main, not pushed): the control, the
address-bar state, both languages, keyboard and outside press, and the in-memory comparator
(`sortListings`) for surfaces that already hold a page of listings.

The frontend asks the API for `newest` when the reader picks `oldest`, `pages-*` or `published-*`,
because the API refuses a sort value it does not know with a 400 and that would cost the reader the
whole page. **The consequence, and the reason this must not ship yet:** for those three keys the
button says one order while the list shows another. That fallback stays as it is until the API
answers the eight values, and this branch does not go to Eyad until then.

When the API answers them, the change on our side is one function: `apiSort` in
`src/lib/live-query.ts`, which today maps everything it cannot send to `newest`.

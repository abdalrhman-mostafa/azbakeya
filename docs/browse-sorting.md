# Ordering the catalogue: the contract

The browse page's sort control, the values it writes to the address bar, and what the API has to do
for those values to mean anything. Written 25 December 2026 for whoever implements the API half.

**Ownership, settled by Eyad on 25 December 2026:** Abdalrhman's side owns the sort API. Our side
owns the in-page control and stops at the address bar. Nothing in this document is a request to
change the frontend; the frontend is done and is on `feat/browse-sort-list`.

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

Worked example, `sort=price_asc`:

| Listing | Details | Price | Position |
| --- | --- | --- | --- |
| A | 8 of 8 | 400 EGP | 1st |
| B | 6 of 8 | 420 EGP | 2nd |
| C | 7 of 8 | 90 EGP | 3rd |
| D | 1 of 8 | 20 EGP | 4th |

A complete listing at 400 EGP outranks a thin one at 20 EGP. C, though cheaper than both A and B,
sits below them because it is less complete. Inside each group, price decides.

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

**Shape:** a stored generated column on `catalog.listings` counting the eight, so nothing has to
remember to update it — the same pattern as `cover_plate_tone` in migration `005`:

```sql
alter table catalog.listings add column if not exists detail_score smallint
  generated always as (
    (case when author_text is not null and btrim(author_text) <> '' then 1 else 0 end) +
    (case when description is not null and btrim(description) <> '' then 1 else 0 end) +
    (case when cover_url is not null and btrim(cover_url) <> '' then 1 else 0 end) +
    (case when isbn_13 is not null then 1 else 0 end) +
    (case when publisher is not null and btrim(publisher) <> '' then 1 else 0 end) +
    (case when page_count is not null then 1 else 0 end) +
    (case when publication_year is not null then 1 else 0 end) +
    (case when edition is not null and btrim(edition) <> '' then 1 else 0 end)
  ) stored;
```

Weighting the eight equally is a judgement, not a measurement: any listing missing three of them is
thinner than one missing one, and the count is the plainest way to say that. If a field ever matters
more than the others, weight it here, in one place.

---

## 5. The gap: a listing has no publication year

`published` cannot be built as things stand.

- `catalog.listings` has no publication year column. The only one in the database is
  `catalog.book_editions.publication_year` (migration `001`), reached through
  `listings.book_edition_id`, which is nullable and null on every listing created by the sell form.
- The year is already available at the two places that matter, and dropped at both:
  - the ISBN lookup returns it — `publishedYear` in `src/app/isbn/[isbn]/route.ts` (frontend);
  - `CreateBookRequest.PublicationYear` is accepted by `POST /api/catalog/books` and written to
    `catalog.book_editions` — but the sell form never calls that endpoint with a year, and
    `CreateListingRequest` / `UpdateListingRequest` (`Modules/Azbakeya.Modules.Catalog/CatalogContracts.cs`)
    have no field for it at all.
- So the missing piece is **the write path only**: a column on `catalog.listings` (the way `publisher`
  was denormalised onto the listing in migration `004`), filled on create and update, backfilled from
  `catalog.book_editions` where `book_edition_id` is set, and sent by the sell form from the lookup it
  already performs.

Until that lands, `published_asc` / `published_desc` order by a column that does not exist, and every
listing sorts as null under it — which, with `nulls last`, is the same list in the same order either
way. That is why the frontend does not send those two yet.

---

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

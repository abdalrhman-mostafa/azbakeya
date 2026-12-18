# Design pass — the 13 recommendations from "Six premium sites, cut down for Azbakeya"

Applied to the source in this archive on 18 Dec 2026. Every item below names the files that
carry it, and what was actually run is at the end.

## The 13

**1. Rebuild the type scale and set the tracking — done.**
`azbakeya-frontend/src/app/globals.css` (the type block). Fraunces is display only:
`.t-display` is `clamp(2.75rem, 4vw, 3rem)` = 44 to 48px, `-0.02em`, line-height 1.08.
`.t-display-xl` is the step past 80px with tracking `-0.05em` (used by `src/app/not-found.tsx`).
Prose is `.t-prose`: Fraunces at 17px / 1.6, measure 66ch. Labels and metadata are one neutral
sans at 13px (`.t-label`, `.t-meta`, the `lbl` utility). Aref Ruqaa is still the wordmark only.
Applied across `src/app/page.tsx`, `src/app/browse/page.tsx`, `src/app/books/[id]/page.tsx`.

**2. Every cover 2:3 on a warm plate — done.**
`src/components/BookCover.tsx`: one ratio, `object-contain`, `--plate-inset` 24px from the shelf
up (8px on a 96px row thumbnail), no radius, no shadow. The plate tone comes from the copy's
condition — `PLATE_TONE` maps `new / like-new / good / acceptable` onto
`--color-plate-new / -like-new / -good / -acceptable`. The tone is a database field (see the
schema section), not a client guess. `src/app/covers/[isbn]/route.ts` now renders the cover at
1200px as WebP and caches the result in-process and for 30 days in the browser/CDN.

**3. Ruled rows instead of cards — done.**
`src/components/BookRow.tsx` and `.row-head` / `.book-row` in `globals.css`. A 1px hairline above
each row, a fixed three-character number column, a 2:3 thumbnail at 96px, title and author, price
right-aligned in tabular figures, and on a phone the price drops under the title.

**4. The homepage shelf, draggable — done.**
`src/components/Shelf.tsx` and the `.shelf-*` rules in `globals.css`. Covers stand on one hairline
rule, two spines are set vertically between every third cover, captions are small caps under the
rule, and the caption under the shelf swaps on the slide-settled event (`onSlideChange` from
Smooothy). Keyboard (arrows, Home, End), the two buttons, and the plain scroll-snap fallback with
the caption following `scrollLeft` are all kept.

**5. One vertical rhythm — done.**
`globals.css`: `--shell: 1180px`, `--gutter: 24px`, 12 columns via `.grid-12` (single column below
1024px), `--rhythm` 96px on a phone and 144px on a desk, `--measure: 66ch`. The home hero, the
nav and the footer sit on the new shell; `.grid-12` lays the hero out 7 / 5.

**6. One accent, used twice per screen — done.**
`--color-accent` / `--color-oxblood` = `#7a2e2e` in `globals.css`. The legacy `brass`, `coral` and
`gold` tokens are remapped onto it, so no brass survives anywhere; `sage` is remapped to a warm
neutral so it stops being a live colour on a button or a badge (`src/lib/ui.ts` `pill.sage` is ink
now). The accent is spent on the listing price and the primary "Contact Seller" button on
`src/app/books/[id]/page.tsx` / `src/components/ListingActions.tsx`, and on the active nav mark in
`src/components/SiteNav.tsx`. It is deliberately not spent on a column of eight prices.

**7. List and grid toggle for the catalogue — done.**
New `src/components/Catalogue.tsx`, wired into `src/app/browse/page.tsx`. One control flips the
same listings between the ruled rows and a cover grid; each cover keeps a view-transition name
(`cover-<id>`, `src/components/BookRow.tsx` gained `viewId`), so the covers move between the two
positions instead of cutting, and `::view-transition-*` in `globals.css` sets the 220ms curve. The
choice is stored per visitor in `localStorage` and read through `useSyncExternalStore`, so the
server render and the first client render agree.

**8. The numbers as a real index — done.**
`.t-index`: tabular figures, brown at 60 percent, a fixed `3ch` column, counting across the page
(`001`…). The detail page prints a folio from a real column: `No. 0141` in
`src/app/books/[id]/page.tsx`, fed by `catalog_no` (see the schema section).

**9. One motion spec — done.**
`globals.css` tokens: colour `140ms`, transform `240ms` on `cubic-bezier(0.22, 0.61, 0.36, 1)`,
`--ease-long` `cubic-bezier(0.625, 0.05, 0, 1)` for big moves, `--ease-spring`
`cubic-bezier(0.28, 1.3, 0.36, 1)` for the heart and toggles only. Every `duration-150` in the app
is now `duration-[140ms]`; the two drawers are 240ms on the long drawer curve. No text enters, no
shadow or filter animates, and `prefers-reduced-motion` still zeroes everything.

**10. Three micro-interactions — done.**
`.link-draw` (the title underline draws in from the left over 180ms, a scaled pseudo-element, not a
width animation), `.cover-lift` (the cover rises 2px on hover with no shadow) and `.cover-action`
("View listing" appears on the cover on hover instead of always sitting there) in `globals.css`,
used by `BookRow`, `Catalogue` and `Shelf`. The heart springs 1 to 1.15 and back over 240ms in
`src/components/FavoriteButton.tsx` (`@keyframes heart-spring`).

**11. The listing detail as a spread — done.**
`src/app/books/[id]/page.tsx`: `.spread` (cover plate left, ruled block right) and `.biblio` rows
for condition, edition, publisher, language, pages, seller, location, genre, ISBN, copies and date.
No boxes. `src/components/BookGallery.tsx` turns the photo strip into numbered plates with
captions ("Plate 2 of 4"), and `src/components/CoverView.tsx` follows the plate tones and lost its
shadow.

**12. Book furniture — done.**
`.dropcap` on the first paragraph of the description (`src/app/books/[id]/page.tsx`), the colophon
"Set in Fraunces and Aref Ruqaa, Cairo." in `src/components/SiteFooter.tsx`, and the plate captions
in `src/components/BookGallery.tsx`.

**13. Paper texture at two percent — done.**
`globals.css`: `body` carries one tiled 48×48 PNG as a data URI (1.6 KB, noise baked to 2 to 3
percent). No extra image request, no live filter, page ground only.

## What the data model gained

`azbakeya-backend/database/migrations/005_listing_bibliography.sql`, in the existing numbered
style and safe to rerun:

- `edition text` — the edition as printed on the copy.
- `page_count int` with a `1..20000` check.
- `catalog_no bigint` — a sequence-backed folio, backfilled in `created_at` order, unique, not null.
- `cover_plate_tone text` — a **generated stored column** derived from `condition`, so the plate
  tone cannot drift from the condition.

Carried end to end: `src/Azbakeya.Domain/Catalog/Listing.cs`,
`src/Azbakeya.Application/Abstractions/IListingRepository.cs`,
`src/Azbakeya.Infrastructure/Database/ListingRepository.cs` (select, insert, update, row map),
`Modules/Azbakeya.Modules.Catalog/CatalogContracts.cs`,
`.../CatalogEndpoints.cs`, `.../ListingValidator.cs`; frontend `src/data/types.ts`,
`src/lib/live.ts`, and the sell form (`src/components/SellForm.tsx` gained Edition and Pages
inputs and lost the colour picker, because the plate tone now follows the condition).

## Deviations, and what is not done

- **Labels at 13px.** `.t-label` and `.t-meta` are 13px as the File asks. A few component-level
  sizes still override it (10px uppercase inside 44px buttons, the 11px line inside a cover), where
  13px uppercase does not fit the control. The scale applies to page labels and metadata.
- **12 columns.** `.grid-12` exists and the home hero uses it; browse, the dashboard and the detail
  page keep their own two-column grids rather than being rebuilt on 12 columns.
- **WebP.** The covers route uses `sharp`, which was already in the tree as a dependency of
  `next`; it is now an explicit dependency in `package.json`. It converts once per ISBN and size
  and caches in-process plus 30 days in the browser. Not tested against a real CDN.
- **Backend not compiled.** No .NET SDK in this environment. The C# changes are mechanical
  (two nullable fields, one long, one generated column through the existing select/insert/update
  paths) but they were **not** built, and the migration was **not** run against PostgreSQL.
- **Not run:** the project's own 26-check browser suite and the 95 backend tests (both need the
  real API and database), `shelf-test.mjs` / `shelf-touch.mjs` / `shots*.mjs`.

## What was run

- `npx next build` — passes (Next 16.5.2, Turbopack), TypeScript included.
- `npx eslint` — 4 errors, all in files this pass did not touch (`IsbnScanner.tsx`,
  `ListingActions.tsx` line 184, `SiteNav.tsx`, `local-store.ts`); the untouched original archive
  reports the same 4. No new lint errors.
- A Chrome run against the built app with a stub API serving listings: home, browse in both views,
  a listing detail at 1440 and 390 wide. No page errors. The shelf caption swapped on settle
  (`001 OF 008 · THE ALCHEMIST · 120 EGP` → `002 OF 008 · مئة عام من العزلة · SWAP`), the grid
  toggle switched views and persisted, and `/covers/<isbn>?s=L` returned 200 through the new
  WebP route.

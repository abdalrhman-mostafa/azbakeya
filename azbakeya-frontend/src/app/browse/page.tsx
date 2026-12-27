import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { languageAlternates } from "@/lib/seo";
import Link from "next/link";
import { Catalogue } from "@/components/Catalogue";
import { SearchEvent } from "@/components/AnalyticsEvents";
import { CatalogueViewToggle } from "@/components/CatalogueView";
import { EmptyState } from "@/components/EmptyState";
import { Filters, FiltersButton } from "@/components/Filters";
import { Pagination } from "@/components/Pagination";
import { SearchBar } from "@/components/SearchBar";
import { SortMenu } from "@/components/SortMenu";
import { XIcon } from "@/components/icons";
import {
  liveGenreCounts,
  liveGenres,
  liveListings,
  liveStockedGovernorates,
} from "@/lib/live";
import { liveLocations } from "@/lib/live-locations";
import { toApiQuery } from "@/lib/live-query";
import {
  PAGE_SIZE,
  activeFilterChips,
  describeDropped,
  resolveBrowseParams,
  buildQuery,
  readParam,
  type BrowseParams,
} from "@/lib/browse";

export const metadata: Metadata = {
  title: "Second-hand books for sale",
  description:
    "Search second-hand books by title, author or ISBN across every Egyptian governorate, filtered by genre, condition and price.",
  alternates: {
    canonical: "/en/browse",
    languages: languageAlternates("/browse"),
  },
  openGraph: {
    title: "Second-hand books for sale",
    description:
      "Search second-hand books by title, author or ISBN across every Egyptian governorate, filtered by genre, condition and price.",
    type: "website",
    url: "/en/browse",
    siteName: "Azbakeya",
    locale: "en_GB",
    images: [
      {
        url: "/og/azbakeya.png",
        width: 1200,
        height: 630,
        alt: "Azbakeya, the second-hand book market in Egypt",
      },
    ],
  },
};

export default async function BrowsePage({
  searchParams,
}: PageProps<"/browse">) {
  const sp = await searchParams;

  const params: BrowseParams = {
    q: readParam(sp.q),
    genre: readParam(sp.genre),
    governorate: readParam(sp.governorate),
    district: readParam(sp.district),
    min: readParam(sp.min),
    max: readParam(sp.max),
    condition: readParam(sp.condition),
    language: readParam(sp.language),
    listingType: readParam(sp.listingType),
    sellerType: readParam(sp.sellerType),
    sort: readParam(sp.sort),
    page: readParam(sp.page),
  };

  const [locations, genres, genreCounts, stockedGovernorates] = await Promise.all([
    liveLocations(),
    liveGenres(),
    liveGenreCounts(),
    liveStockedGovernorates(),
  ]);
  const genreIds = new Map(genres.map((genre) => [genre.nameEn, genre.id]));

  // Every filter value is resolved before anything reads it: what the page draws a chip from and
  // what it asks the API for are the same object, so the count and the chips cannot disagree.
  const resolved = resolveBrowseParams(params, { genres, governorates: locations.governorates });
  const filters = resolved.params;
  const governorate = filters.governorate
    ? locations.governorates.find((g) => g.name === filters.governorate)
    : undefined;
  const district =
    governorate && filters.district
      ? locations.districts.find(
          (d) => d.governorateId === governorate.id && d.name === filters.district,
        )
      : undefined;

  const page = Number(filters.page ?? 1);
  const live = await liveListings(
    toApiQuery(filters, {
      page,
      pageSize: PAGE_SIZE,
      governorateId: governorate?.id,
      districtId: district?.id,
      genreIds,
    }),
  );

  const totalPages = Math.max(1, Math.ceil(live.total / PAGE_SIZE));
  // A page past the end is not an empty catalogue. Send the reader to the last real page.
  if (page > totalPages) {
    redirect(`/en/browse${buildQuery(filters, { page: totalPages > 1 ? String(totalPages) : undefined })}`);
  }

  // A page past the end (a hand-edited ?page=999, or a filter applied while deep in the list) used
  // to print "showing 7985-14": the first number came from the page and the second was clamped to
  // the total. Both ends are clamped now, and a range with nothing in it is not printed at all.
  const rangeFrom = Math.min((page - 1) * PAGE_SIZE + 1, live.total);
  const rangeTo = Math.min(page * PAGE_SIZE, live.total);
  const chips = activeFilterChips(filters);


  return (
    <div className="shell section phone-section pb-16">
      <SearchEvent query={filters.q ?? ""} results={live.total} where="catalogue" />
      <div className="max-w-[600px]">
        <h1 className="t-h1 text-brown">Browse Books</h1>
        <p className="t-prose mt-3 text-brown-2">
          Every listing below belongs to a reader or a bookshop, priced by them. Contact the seller
          directly when you find your copy.
        </p>
      </div>

      <div className="mt-6 max-w-[600px]">
        <SearchBar defaultValue={params.q ?? ""} size="md" />
      </div>

      {chips.length > 0 && (
        <ul className="mt-4 flex flex-wrap items-center gap-2">
          {chips.map((chip) => (
            <li key={chip.key}>
              <Link
                href={`/en/browse${buildQuery(filters, {
                  [chip.key]: undefined,
                  page: undefined,
                })}`}
                className="inline-flex h-8 items-center gap-1.5 border border-rule-2 bg-cream-2 px-3 text-[11.5px] text-brown-2 transition-colors duration-[140ms] ease-out hover:border-brown"
              >
                {chip.label}
                <XIcon size={12} className="text-muted" />
              </Link>
            </li>
          ))}
          <li>
            <Link
              href="/en/browse"
              className="t-label inline-flex h-8 items-center border-b border-rule-2 px-2 text-brown-2 transition-colors duration-[140ms] hover:border-brown hover:text-brown"
            >
              Clear filters
            </Link>
          </li>
        </ul>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:mt-8 lg:grid-cols-[248px_1fr] lg:gap-10">
        <Filters
          params={filters}
          resultCount={live.total}
          locations={locations}
          genres={genres}
          genreCounts={genreCounts}
          stockedGovernorates={stockedGovernorates}
        />

        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
            <p className="t-label order-last whitespace-nowrap text-muted sm:order-first">
              <span className="text-brown">{live.total}</span>{" "}
              {live.total === 1 ? "book" : "books"}
              {/* One result is the whole list, so "showing 1–1" only repeats the count. */}
              {live.total > 1 && rangeFrom <= rangeTo && (
                <span className="hidden sm:inline">
                  {" "}
                  · showing {rangeFrom}–{rangeTo}
                </span>
              )}
            </p>
            <div className="flex min-w-0 shrink-0 items-center gap-2">
              {/* One way into the filters, beside the sort control and the same shape as it. */}
              <FiltersButton activeCount={chips.length} className="lg:hidden" />
              <SortMenu params={filters} />
              {/* the phone: the view control rides the count line instead of a row of its own */}
              <CatalogueViewToggle size="sm" className="lg:hidden" />
            </div>
          </div>

          {!live.reachable && (
            <p className="t-body-sm mt-4 border border-rule bg-cream-2 px-4 py-3 text-brown-2">
              The catalogue is unreachable right now. Reload the page in a moment.
            </p>
          )}

          {resolved.dropped.length > 0 && (
            <p className="t-body-sm mt-4 border border-rule bg-cream-2 px-4 py-3 text-brown-2">
              Ignored a filter the catalogue cannot read: {describeDropped(resolved.dropped)}. It was not applied.
            </p>
          )}

          {live.listings.length === 0 ? (
            <EmptyState
              title={
                live.total === 0 && chips.length === 0
                  ? "No books are listed yet"
                  : "No books match these filters"
              }
              body={
                live.total === 0 && chips.length === 0
                  ? "The catalogue is empty. List the first book and it shows up here immediately."
                  : "Try a wider price range, another governorate, or search the author instead of the title."
              }
            />
          ) : (
            <>
              <Catalogue books={live.listings} startIndex={(page - 1) * PAGE_SIZE} />
              <Pagination params={filters} page={page} totalPages={totalPages} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { Catalogue } from "@/components/Catalogue";
import { CatalogueViewToggle } from "@/components/CatalogueView";
import { EmptyState } from "@/components/EmptyState";
import { Filters } from "@/components/Filters";
import { Pagination } from "@/components/Pagination";
import { SearchBar } from "@/components/SearchBar";
import { SortSelect } from "@/components/SortSelect";
import { XIcon } from "@/components/icons";
import { liveGenreCounts, liveGenres, liveListings } from "@/lib/live";
import { liveLocations } from "@/lib/live-locations";
import { toApiQuery } from "@/lib/live-query";
import {
  PAGE_SIZE,
  activeFilterChips,
  buildQuery,
  readParam,
  type BrowseParams,
} from "@/lib/browse";

import { browseMetadataPolicy, buildAlternates, buildOgLocale } from "@/lib/seo";

export async function generateMetadata({
  searchParams,
}: PageProps<"/browse">): Promise<Metadata> {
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
  const policy = browseMetadataPolicy("/en/browse", params);
  const title = params.genre ? `${params.genre} Books` : params.governorate ? `Books in ${params.governorate}` : "Browse Books";
  const description = "Search second-hand books by title, author or ISBN across every Egyptian governorate.";
  return {
    title,
    description,
    robots: policy.robots,
    alternates: buildAlternates(policy.canonical, policy.canonical, policy.canonical.replace(/^\/en\/browse/, "/browse")),
    openGraph: { title, description, type: "website", url: policy.canonical, ...buildOgLocale("en") },
    twitter: { card: "summary", title, description },
  };
}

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

  const [locations, genres, genreCounts] = await Promise.all([
    liveLocations(),
    liveGenres(),
    liveGenreCounts(),
  ]);
  const genreIds = new Map(genres.map((genre) => [genre.nameEn, genre.id]));

  // The filter UI sends names; the API filters by id, so names are resolved against the live list.
  const governorate = params.governorate
    ? locations.governorates.find((g) => g.name === params.governorate)
    : undefined;
  const district =
    governorate && params.district
      ? locations.districts.find(
          (d) => d.governorateId === governorate.id && d.name === params.district,
        )
      : undefined;

  const page = Math.max(1, Number(params.page ?? 1) || 1);
  const live = await liveListings(
    toApiQuery(params, {
      page,
      pageSize: PAGE_SIZE,
      governorateId: governorate?.id,
      districtId: district?.id,
      genreIds,
    }),
  );

  const totalPages = Math.max(1, Math.ceil(live.total / PAGE_SIZE));

  // A page past the end (a hand-edited ?page=999, or a filter applied while deep in the list) used
  // to print "showing 7985-14": the first number came from the page and the second was clamped to
  // the total. Both ends are clamped now, and a range with nothing in it is not printed at all.
  const rangeFrom = Math.min((page - 1) * PAGE_SIZE + 1, live.total);
  const rangeTo = Math.min(page * PAGE_SIZE, live.total);
  const chips = activeFilterChips(params);
  const unknownGovernorate = Boolean(params.governorate) && !governorate;

  return (
    <div className="shell section phone-section pb-16">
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
                href={`/browse${buildQuery(params, {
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
              href="/browse"
              className="t-label inline-flex h-8 items-center border-b border-rule-2 px-2 text-brown-2 transition-colors duration-[140ms] hover:border-brown hover:text-brown"
            >
              Clear filters
            </Link>
          </li>
        </ul>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:mt-8 lg:grid-cols-[248px_1fr] lg:gap-10">
        <Filters
          params={params}
          resultCount={live.total}
          locations={locations}
          genres={genres}
          genreCounts={genreCounts}
        />

        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
            <p className="t-label whitespace-nowrap text-muted">
              <span className="text-brown">{live.total}</span>{" "}
              {live.total === 1 ? "book" : "books"}
              {live.total > 0 && rangeFrom <= rangeTo && (
                <span className="hidden sm:inline">
                  {" "}
                  · showing {rangeFrom}–{rangeTo}
                </span>
              )}
            </p>
            <div className="flex shrink-0 items-center gap-3">
              <SortSelect params={params} />
              {/* the phone: the view control rides the count line instead of a row of its own */}
              <CatalogueViewToggle size="sm" className="lg:hidden" />
            </div>
          </div>

          {!live.reachable && (
            <p className="t-body-sm mt-4 border border-rule bg-cream-2 px-4 py-3 text-brown-2">
              The catalogue is unreachable right now. Reload the page in a moment.
            </p>
          )}

          {unknownGovernorate && (
            <p className="t-body-sm mt-4 border border-rule bg-cream-2 px-4 py-3 text-brown-2">
              No governorate called “{params.governorate}” exists in the catalogue, so that filter
              was not applied.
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
              <Pagination params={params} page={page} totalPages={totalPages} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

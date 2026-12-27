import type { Metadata } from "next";
import { redirect } from "next/navigation";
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

import { t, type StringId } from "@/lib/i18n/dictionary";

type Tr = (id: StringId) => string;

/** The vocabulary chips read from the dictionary; places and genres read their own Arabic name. */
function chipLabel(
  chip: { key: keyof BrowseParams; label: string },
  tr: Tr,
  arabicNames: Map<string, string>,
): string {
  if (chip.key === "min") return `من ${chip.label.replace(/\D/g, "")} ج.م`;
  if (chip.key === "max") return `حتى ${chip.label.replace(/\D/g, "")} ج.م`;
  if (chip.key === "condition") return tr(`cond.${chip.label}` as StringId);
  if (chip.key === "listingType") return tr(`type.${chip.label}` as StringId);
  if (chip.key === "sellerType") return tr(`seller.${chip.label}` as StringId);
  if (chip.key === "language") return tr(`lang.${chip.label}` as StringId);
  return arabicNames.get(chip.label) ?? chip.label;
}

import { browseMetadataPolicy, languageAlternates } from "@/lib/seo";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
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
  const policy = browseMetadataPolicy("/browse", params);
  const title = "تصفّح الكتب — أزبكية";
  const description = "كتب مستعملة معروضة في مصر، من أصحابها والمكتبات. صفِّ بحسب التصنيف والحالة والسعر.";
  return {
    title: { absolute: title },
    description,
    robots: policy.robots,
    alternates: { canonical: policy.canonical, languages: languageAlternates("/browse") },
    openGraph: {
      title,
      description,
      type: "website",
      url: policy.canonical,
      locale: "ar_EG",
      siteName: "أزبكية",
      images: [{ url: "/og/azbakeya.png", width: 1200, height: 630, alt: "أزبكية، سوق الكتب المستعملة في القاهرة" }],
    },
    twitter: { card: "summary", title, description },
  };
}

export default async function ArabicBrowsePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tr = (id: StringId) => t("ar", id);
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
  // Places and genres carry their own Arabic name in the catalogue; the chip shows that one.
  const arabicNames = new Map<string, string>();
  for (const genre of genres) {
    if (genre.nameAr) arabicNames.set(genre.nameEn, genre.nameAr);
  }
  for (const place of [...locations.governorates, ...locations.districts]) {
    if (place.nameAr) arabicNames.set(place.name, place.nameAr);
  }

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
    redirect(`/browse${buildQuery(filters, { page: totalPages > 1 ? String(totalPages) : undefined })}`);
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
        <h1 className="t-h1 text-brown">تصفّح الكتب</h1>
        <p className="t-prose mt-3 text-brown-2">
          كتب مستعملة معروضة في مصر، من أصحابها والمكتبات. صفِّ بحسب التصنيف والحالة والسعر.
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
                href={`/browse${buildQuery(filters, {
                  [chip.key]: undefined,
                  page: undefined,
                })}`}
                className="inline-flex h-8 items-center gap-1.5 border border-rule-2 bg-cream-2 px-3 text-[11.5px] text-brown-2 transition-colors duration-[140ms] ease-out hover:border-brown"
              >
                {chipLabel(chip, tr, arabicNames)}
                <XIcon size={12} className="text-muted" />
              </Link>
            </li>
          ))}
          <li>
            <Link
              href="/browse"
              className="t-label inline-flex h-8 items-center border-b border-rule-2 px-2 text-brown-2 transition-colors duration-[140ms] hover:border-brown hover:text-brown"
            >
              مسح الفلاتر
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
            {/* Arabic counts the noun three ways, and the number is already inside the words for
                one and two: "1 كتاب واحد" counted the same book twice. One result is also the whole
                list, so "عرض 1–1" only repeated what the line already said. */}
            <p className="t-label order-last whitespace-nowrap text-muted sm:order-first">
              {live.total === 1 ? (
                "كتاب واحد"
              ) : live.total === 2 ? (
                "كتابان"
              ) : (
                <>
                  <span className="text-brown">{live.total}</span>
                  {live.total <= 10 ? " كتب" : " كتابًا"}
                </>
              )}
              {live.total > 1 && rangeFrom <= rangeTo && (
                <span className="hidden sm:inline">
                  {" "}
                  · عرض {rangeFrom}–{rangeTo}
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
              تعذّر الوصول إلى الكتب الآن. أعد تحميل الصفحة بعد قليل.
            </p>
          )}

          {resolved.dropped.length > 0 && (
            <p className="t-body-sm mt-4 border border-rule bg-cream-2 px-4 py-3 text-brown-2">
              فلتر غير معروف تم تجاهله: {describeDropped(resolved.dropped)}.
            </p>
          )}

          {live.listings.length === 0 ? (
            <EmptyState
              title={
                live.total === 0 && chips.length === 0
                  ? "لا كتب معروضة بعد."
                  : "لا كتب بهذه الفلاتر."
              }
              body={
                live.total === 0 && chips.length === 0
                  ? "اعرض أول كتاب، وسيظهر هنا فورًا."
                  : "جرّب نطاق سعر أوسع، أو محافظة أخرى، أو ابحث باسم المؤلف بدل العنوان."
              }
            />
          ) : (
            <>
              <Catalogue
                books={live.listings}
                startIndex={(page - 1) * PAGE_SIZE}
                placeNames={arabicNames}
              />
              <Pagination params={filters} page={page} totalPages={totalPages} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

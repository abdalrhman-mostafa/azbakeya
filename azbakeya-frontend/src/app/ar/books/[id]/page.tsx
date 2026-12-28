import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookGallery } from "@/components/BookGallery";
import { BookView } from "@/components/AnalyticsEvents";
import {
  ConditionBadge,
  ListingTypeBadge,
  SellerTypePill,
  StatusBadge,
  VerifiedPill,
} from "@/components/Badges";
import { FavoriteStat } from "@/components/FavoriteButton";
import { HowToGetThere } from "@/components/HowToGetThere";
import { ListingActions, ReportListingLink } from "@/components/ListingActions";
import { AddToRequest } from "@/components/AddToRequest";
import { MoreFromGenre } from "@/components/MoreFromGenre";
import { ReservationPanel } from "@/components/ReservationPanel";
import { ShareListing } from "@/components/ShareListing";
import { ChevronRightIcon, EyeIcon, MapPinIcon } from "@/components/icons";
import { liveListing, liveSeller } from "@/lib/live";
import { liveLocations } from "@/lib/live-locations";
import { liveGenres } from "@/lib/live";
import { formatCount, formatDate, relativeDays, todayInCairo, joinList } from "@/lib/format";
import { cx } from "@/lib/ui";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { JsonLd } from "@/components/JsonLd";
import { bookJsonLd, breadcrumbJsonLd, listingDescription } from "@/lib/seo";
import { listingTitle } from "@/lib/listing-title";

type Tr = (id: StringId) => string;

function relativeAr(iso: string): string {
  // One helper for every Arabic "how long ago", so the counted days and months agree everywhere.
  return relativeDays(iso, todayInCairo(), "ar");
}

function conditionLabel(value: string, tr: Tr): string {
  return tr(`cond.${value}` as StringId);
}

function languageLabel(value: string, tr: Tr): string {
  const map: Record<string, StringId> = {
    Arabic: "lang.Arabic",
    English: "lang.English",
    French: "lang.French",
    Other: "lang.Other",
  };
  return map[value] ? tr(map[value]) : value;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const book = await liveListing(id);
  if (!book) return { title: "لم نجد هذا العرض" };
  return {
    title: { absolute: `${book.titleAr || book.title} — ${book.authorAr || book.author} · أزبكية` },
    description: listingDescription(book, "ar"),
    alternates: {
      canonical: `/books/${id}`,
      languages: { ar: `/books/${id}`, en: `/en/books/${id}`, "x-default": `/books/${id}` },
    },
    openGraph: {
      type: "book",
      title: `${book.titleAr || book.title} — ${book.authorAr || book.author}`,
      description: listingDescription(book, "ar"),
      url: `/books/${id}`,
      siteName: "أزبكية",
      locale: "ar_EG",
      // The Arabic card, not the English one: the picture is read before the words are.
      images: [
        {
          url: `/books/${id}/opengraph-image`,
          width: 1200,
          height: 630,
          alt: `${book.titleAr || book.title} — ${book.authorAr || book.author}`,
        },
      ],
    },
    ...(book.status === "Active" || book.status === "Reserved"
      ? {}
      : { robots: { index: false, follow: true } }),
  };
}

export default async function ArabicBookPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const tr = (id: StringId) => t("ar", id);
  const { id } = await params;
  const book = await liveListing(id, true);
  if (!book || book.status === "Draft") {
    notFound();
  }

  // A bookstore has a public store page; an individual seller has none, so the listing is all we show.
  const seller =
    (await liveSeller(book.sellerId)) ?? {
      id: book.sellerId,
      name: "Individual seller",
      type: "Individual" as const,
      verified: false,
      governorate: book.governorate,
      district: book.district,
      bio: "",
      joinedAt: "",
    };

  // The listing carries the English place name; the Arabic one sits beside it in the reference.
  const [locations, genres] = await Promise.all([liveLocations(), liveGenres()]);
  const genreName = genres.find((g) => g.nameEn === book.genre)?.nameAr || book.genre;
  const placeNames = new Map<string, string>();
  for (const place of [...locations.governorates, ...locations.districts]) {
    if (place.nameAr) placeNames.set(place.name, place.nameAr);
  }
  const place = (name: string) => placeNames.get(name) ?? name;

  const unavailable = book.status !== "Active";
  const folio =
    typeof book.catalogNo === "number" ? `No. ${String(book.catalogNo).padStart(4, "0")}` : null;

  return (
    <div className="shell section pb-24">
      <BookView listingId={book.id} />
      <JsonLd
        data={[
          bookJsonLd(book, seller.name, "ar"),
          breadcrumbJsonLd([
            { name: "أزبكية", path: "/" },
            { name: "تصفّح الكتب", path: "/browse" },
            { name: book.titleAr || book.title, path: `/books/${book.id}` },
          ]),
        ]}
      />
      <Link
        href="/browse"
        className="t-label inline-flex items-center gap-1.5 py-1 text-muted transition-colors duration-[140ms] hover:text-brown"
      >
        <ChevronRightIcon size={15} />
        رجوع إلى التصفح
      </Link>

      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-rule-2 pb-2">
        <p className="t-label folio text-muted">{folio ? tr("listing.folio").replace("{n}", String(book.catalogNo).padStart(4, "0")) : "الفهرس"}</p>
        <p className="t-label text-muted">{tr("listing.listing")}</p>
      </div>

      {unavailable && (
        <div className="mt-4 flex flex-wrap items-center gap-3 border-b border-rule pb-3">
          <StatusBadge status={book.status} />
          <p className="t-meta text-brown-2">
            {book.status === "Reserved"
              ? tr("listing.reservedBanner")
              : book.status === "Sold"
                ? tr("listing.soldBanner")
                : tr("listing.unavailableBanner")}
          </p>
        </div>
      )}

      {/* the spread: the cover plate on the left, the ruled bibliographic block on the right */}
      <div className="spread mt-8">
        <BookGallery book={book} />

        <div>
          <h1 className="t-h1 break-words text-brown">{listingTitle(book.title, "ar")}</h1>
          {/* اسم المكتبة تحت العنوان، مربوط بصفحة المكتبة. البائع الفرد مش بيظهر تحته حاجة. */}
          {book.sellerName && book.sellerSlug && (
            <Link
              href={`/s/${book.sellerSlug}`}
              className="mt-1.5 inline-block text-[13.5px] text-brown-2 underline decoration-rule underline-offset-4 hover:text-brown"
            >
              {book.sellerName}
            </Link>
          )}
          {book.titleAr && (
            <p dir="auto" className="font-arabic mt-2 text-[19px] break-words text-brown-2">
              {book.titleAr}
            </p>
          )}
          <p className="t-prose mt-3 break-words text-muted">
            {tr("book.by").replace("{author}", book.author)}
            {book.authorAr ? (
              <span dir="auto" className="font-arabic">
                {" · "}
                {book.authorAr}
              </span>
            ) : null}
          </p>

          {/* Three facts on one line read as one sentence without something between them: "جيد للبيع
              أضيف قبل 6 أيام". The dot is the separator in both languages. */}
          <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1">
            <ConditionBadge condition={book.condition} />
            <span aria-hidden="true" className="text-muted">·</span>
            <ListingTypeBadge type={book.listingType} />
            <span aria-hidden="true" className="text-muted">·</span>
            <span className="t-meta text-muted">{tr("book.listed").replace("{time}", relativeAr(book.listedAt))}</span>
          </div>

          <div className="mt-6 flex items-end justify-between gap-4 border-y border-rule-2 py-4">
            <div>
              {book.priceEgp === null ? (
                <p className="font-display text-[26px] leading-none font-semibold tracking-[-0.02em] text-accent">
                  {tr("book.exchangeOnly")}
                </p>
              ) : (
                <p className="font-display text-[32px] leading-none font-semibold tracking-[-0.02em] text-accent tabular-nums">
                  {book.priceAsEntered} <span className="t-label align-baseline">{tr("unit.egp")}</span>
                </p>
              )}
              <p className="t-meta mt-2 text-muted">{tr("book.priceNote")}</p>
            </div>
            <div className="text-right">
              <p className="t-meta flex items-center justify-end gap-1.5 text-muted tabular-nums">
                <EyeIcon size={14} />
                {formatCount(book.views)}
                <span className="sr-only"> {tr("book.viewsLabel")}</span>
              </p>
              <FavoriteStat
                listingId={book.id}
                base={book.favoriteCount}
                label={tr("book.favoritesLabel")}
              />
            </div>
          </div>

          <div className="mt-5 space-y-3">
            {/* The hold comes first: reserving the copy is what a buyer does before anything else,
                and the seller's two answers (confirm, release) live in the same panel. */}
            <ReservationPanel book={book} />
            {unavailable ? (
              <Link
                href="/browse"
                className="inline-flex h-12 items-center justify-center border border-brown px-6 text-[10px] font-medium tracking-[0.2em] uppercase text-brown transition-colors duration-[140ms] hover:bg-brown hover:text-cream-2"
              >
                {tr("book.findSimilar")}
              </Link>
            ) : (
              <>
                <ListingActions book={book} seller={seller} />
                {/* جمع كتب من نفس المكتبة في طلب واحد أرخص من رسالة لكل كتاب. */}
                <AddToRequest
                  book={{
                    id: book.id,
                    title: book.title,
                    priceAsEntered: book.priceAsEntered,
                    sellerId: book.sellerId,
                  }}
                  sellerName={seller.name}
                />
              </>
            )}
          </div>

          <ShareListing book={book} />

          {/* the bibliographic block: one hairline per line, no boxes */}
          <dl className="biblio mt-10">
            <BiblioRow label={tr("book.row.condition")} value={conditionLabel(book.condition, tr)} />
            <BiblioRow label={tr("book.row.edition")} value={book.edition || tr("book.notStated")} />
            <BiblioRow label={tr("book.row.publisher")} value={book.publisher || tr("book.notStated")} />
            <BiblioRow label={tr("book.row.language")} value={languageLabel(book.language, tr)} />
            <BiblioRow
              label={tr("book.row.pages")}
              value={book.pageCount ? String(book.pageCount) : tr("book.notStated")}
              mono={Boolean(book.pageCount)}
            />
            <BiblioRow label={tr("book.row.seller")} value={seller.name} />
            <BiblioRow label={tr("book.row.location")} value={joinList([place(book.district), place(book.governorate)], "ar")} />
            <BiblioRow label={tr("book.row.genre")} value={genreName} />
            {book.isbn && <BiblioRow label="ISBN" value={book.isbn} mono />}
            <BiblioRow label={tr("book.row.copies")} value={`${book.quantity}`} mono />
            <BiblioRow label={tr("book.row.listed")} value={formatDate(book.listedAt, "ar")} />
          </dl>

          {book.description && (
            <div className="mt-10">
              <p className="t-label text-muted">{tr("book.about")}</p>
              <p className="t-prose mt-3 break-words text-brown-2">{book.description}</p>
            </div>
          )}

          <div className="mt-10 border-t border-rule-2 pt-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="t-label text-muted">{tr("book.sellerHeading")}</p>
                <p className="t-h3 mt-1 break-words text-brown">{seller.name}</p>
              </div>
              <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                <SellerTypePill type={seller.type} />
                <VerifiedPill verified={seller.verified} type={seller.type} />
              </div>
            </div>

            {seller.bio && <p className="t-prose mt-3 break-words text-brown-2">{seller.bio}</p>}

            <p className="t-meta mt-3 flex items-center gap-1.5 text-muted">
              <MapPinIcon size={14} />
              {joinList([place(seller.district), place(seller.governorate)], "ar") ||
                joinList([book.district, book.governorate], "ar") ||
                "مصر"}
              {seller.joinedAt ? ` · عضو منذ ${formatDate(seller.joinedAt, "ar")}` : ""}
            </p>

            <div className="mt-4 flex items-center justify-between gap-3">
              <Link
                href={`/sellers/${seller.id}`}
                className="t-label inline-flex h-10 items-center border border-rule-2 px-4 text-brown-2 transition-colors duration-[140ms] hover:border-brown hover:text-brown"
              >
                ملف البائع
              </Link>
              <ReportListingLink book={book} />
            </div>
          </div>

          {/* The address and the shop's own note on how to reach it, on every book it lists. */}
          <HowToGetThere
            locale="ar"
            branches={seller.branches ?? []}
            place={
              joinList([place(book.district), place(book.governorate)], "ar") ||
              joinList([place(seller.district), place(seller.governorate)], "ar")
            }
            placeName={place}
          />
        </div>
      </div>

      {/* A reader who does not want this copy needs a way out of the page that is not Back. */}
      <MoreFromGenre
        locale="ar"
        genre={book.genre}
        genreId={genres.find((g) => g.nameEn === book.genre)?.id}
        genreName={genreName}
        currentId={book.id}
        placeNames={placeNames}
      />
    </div>
  );
}

function BiblioRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="biblio-row">
      <dt className="t-label text-muted">{label}</dt>
      <dd className={cx("t-body-sm break-words text-brown", mono && "tabular-nums")}>{value}</dd>
    </div>
  );
}

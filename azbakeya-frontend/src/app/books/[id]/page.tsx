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
import { ChevronLeftIcon, EyeIcon, MapPinIcon } from "@/components/icons";
import { JsonLd } from "@/components/JsonLd";
import { t } from "@/lib/i18n/dictionary";
import { liveGenres, liveListing, liveSeller } from "@/lib/live";
import { bookJsonLd, breadcrumbJsonLd, languageAlternates, listingDescription } from "@/lib/seo";
import { formatCount, formatDate, relativeDays } from "@/lib/format";
import { cx } from "@/lib/ui";
import { listingTitle } from "@/lib/listing-title";

export async function generateMetadata({
  params,
}: PageProps<"/books/[id]">): Promise<Metadata> {
  const { id } = await params;
  const book = await liveListing(id);
  if (!book) return { title: "Listing not found", robots: { index: false, follow: false } };

  // The seller's own note is often a few characters long, and it is what the page used to hand a
  // search engine. The sentence is composed instead, so every listing describes itself.
  const description = listingDescription(book, "en");
  const path = `/en/books/${id}`;

  return {
    title: `${listingTitle(book.title)} by ${book.author}`,
    description,
    alternates: {
      canonical: path,
      languages: languageAlternates(`/books/${id}`),
    },
    openGraph: {
      type: "book",
      title: `${listingTitle(book.title)} by ${book.author}`,
      description,
      url: path,
      // The card this listing draws for itself: the cover, the title, the price and the condition.
      images: [
        {
          url: `${path}/opengraph-image`,
          width: 1200,
          height: 630,
          alt: `${listingTitle(book.title)} — ${book.author}`,
        },
      ],
    },
    // A copy that has gone keeps its page for anyone following an old link, but the live listing of
    // the same book is what a search for the title should land on.
    ...(book.status === "Active" || book.status === "Reserved"
      ? {}
      : { robots: { index: false, follow: true } }),
  };
}

export default async function BookPage({ params }: PageProps<"/books/[id]">) {
  const { id } = await params;
  const book = await liveListing(id, true);
  if (!book || book.status === "Draft") {
    notFound();
  }

  // The seller, and the genre's own id for the section at the bottom: one round trip, not two.
  const [sellerRecord, genres] = await Promise.all([liveSeller(book.sellerId), liveGenres()]);
  const genreId = genres.find((genre) => genre.nameEn === book.genre)?.id;

  // A bookstore has a public store page; an individual seller has none, so the listing is all we show.
  const seller =
    sellerRecord ?? {
      id: book.sellerId,
      name: "Individual seller",
      type: "Individual" as const,
      verified: false,
      governorate: book.governorate,
      district: book.district,
      bio: "",
      joinedAt: "",
    };

  const unavailable = book.status !== "Active";
  const folio =
    typeof book.catalogNo === "number" ? `No. ${String(book.catalogNo).padStart(4, "0")}` : null;

  return (
    <div className="shell section pb-24">
      <BookView listingId={book.id} />
      <JsonLd
        data={[
          bookJsonLd(book, seller.name, "en"),
          breadcrumbJsonLd([
            { name: "Azbakeya", path: "/" },
            { name: "Browse", path: "/browse" },
            { name: listingTitle(book.title), path: `/books/${book.id}` },
          ]),
        ]}
      />
      <Link
        href="/en/browse"
        className="t-label inline-flex items-center gap-1.5 py-1 text-muted transition-colors duration-[140ms] hover:text-brown"
      >
        <ChevronLeftIcon size={15} />
        Back to Browse
      </Link>

      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-rule-2 pb-2">
        <p className="t-label folio text-muted">{folio ?? "Catalogue"}</p>
        <p className="t-label text-muted">Listing</p>
      </div>

      {unavailable && (
        <div className="mt-4 flex flex-wrap items-center gap-3 border-b border-rule pb-3">
          <StatusBadge status={book.status} />
          {/* The sentence is the dictionary's, in both languages. Interpolating the status here is
              what printed a bare "reserved" in the body font beside the badge, and what put an
              English status word inside an Arabic sentence on the favourites page. */}
          <p className="t-meta text-brown-2">
            {book.status === "Reserved"
              ? t("en", "listing.reservedBanner")
              : book.status === "Sold"
                ? t("en", "listing.soldBanner")
                : t("en", "listing.unavailableBanner")}
          </p>
        </div>
      )}

      {/* the spread: the cover plate on the left, the ruled bibliographic block on the right */}
      <div className="spread mt-8">
        <BookGallery book={book} />

        <div>
          <h1 className="t-h1 break-words text-brown">{listingTitle(book.title)}</h1>
          {/* A shop's name under the title, linked to the shop's own page. An individual seller
              gets nothing here: the book is the subject, and the person is met further down. */}
          {book.sellerName && book.sellerSlug && (
            <Link
              href={`/en/s/${book.sellerSlug}`}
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
            by {book.author}
            {book.authorAr ? (
              <span dir="auto" className="font-arabic">
                {" · "}
                {book.authorAr}
              </span>
            ) : null}
          </p>

          {/* Three facts on one line read as one sentence without something between them: "Good For
              sale Listed 6 days ago". The dot is the separator in both languages, and it is its own
              element so it never ends up inside a badge's tracking. */}
          <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1">
            <ConditionBadge condition={book.condition} />
            <span aria-hidden="true" className="text-muted">·</span>
            <ListingTypeBadge type={book.listingType} />
            <span aria-hidden="true" className="text-muted">·</span>
            <span className="t-meta text-muted">Listed {relativeDays(book.listedAt)}</span>
          </div>

          <div className="mt-6 flex items-end justify-between gap-4 border-y border-rule-2 py-4">
            <div>
              {book.priceEgp === null ? (
                <p className="font-display text-[26px] leading-none font-semibold tracking-[-0.02em] text-accent">
                  Exchange only
                </p>
              ) : (
                <p className="font-display text-[32px] leading-none font-semibold tracking-[-0.02em] text-accent tabular-nums">
                  {book.priceAsEntered} <span className="t-label align-baseline">EGP</span>
                </p>
              )}
              <p className="t-meta mt-2 text-muted">Set by the seller. Azbakeya never changes it.</p>
            </div>
            <div className="text-right">
              <p className="t-meta flex items-center justify-end gap-1.5 text-muted tabular-nums">
                <EyeIcon size={14} />
                {formatCount(book.views)}
                <span className="sr-only"> views</span>
              </p>
              <FavoriteStat listingId={book.id} base={book.favoriteCount} label="saved" />
            </div>
          </div>

          <div className="mt-5 space-y-3">
            {/* The hold comes first: reserving the copy is what a buyer does before anything else,
                and the seller's two answers (confirm, release) live in the same panel. */}
            <ReservationPanel book={book} />
            {unavailable ? (
              <Link
                href="/en/browse"
                className="inline-flex h-12 items-center justify-center border border-brown px-6 text-[10px] font-medium tracking-[0.2em] uppercase text-brown transition-colors duration-[140ms] hover:bg-brown hover:text-cream-2"
              >
                Find a similar copy
              </Link>
            ) : (
              <>
                <ListingActions book={book} seller={seller} />
                {/* Gathering several books is the cheap way to ask one shop about a pile of them. */}
                <AddToRequest
                  book={{
                    id: book.id,
                    title: listingTitle(book.title),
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
            <BiblioRow label="Condition" value={book.condition} />
            <BiblioRow label="Edition" value={book.edition || "Not stated"} />
            <BiblioRow label="Publisher" value={book.publisher || "Not stated"} />
            <BiblioRow label="Language" value={book.language} />
            <BiblioRow
              label="Pages"
              value={book.pageCount ? String(book.pageCount) : "Not stated"}
              mono={Boolean(book.pageCount)}
            />
            <BiblioRow label="Seller" value={seller.name} />
            <BiblioRow label="Location" value={`${book.district}, ${book.governorate}`} />
            <BiblioRow label="Genre" value={book.genre} />
            {book.isbn && <BiblioRow label="ISBN" value={book.isbn} mono />}
            <BiblioRow label="Copies" value={`${book.quantity}`} mono />
            <BiblioRow label="Listed" value={formatDate(book.listedAt)} />
          </dl>

          {book.description && (
            <div className="mt-10">
              <p className="t-label text-muted">About this copy</p>
              <p className="t-prose mt-3 break-words text-brown-2">{book.description}</p>
            </div>
          )}

          <div className="mt-10 border-t border-rule-2 pt-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="t-label text-muted">Seller</p>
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
              {[seller.district, seller.governorate].filter(Boolean).join(", ") ||
                [book.district, book.governorate].filter(Boolean).join(", ") ||
                "Egypt"}
              {seller.joinedAt ? ` · Joined ${formatDate(seller.joinedAt)}` : ""}
            </p>

            <div className="mt-4 flex items-center justify-between gap-3">
              <Link
                href={`/en/sellers/${seller.id}`}
                className="t-label inline-flex h-10 items-center border border-rule-2 px-4 text-brown-2 transition-colors duration-[140ms] hover:border-brown hover:text-brown"
              >
                Seller profile
              </Link>
              <ReportListingLink book={book} />
            </div>
          </div>

          {/* The address and the shop's own note on how to reach it, on every book it lists. */}
          <HowToGetThere
            locale="en"
            branches={seller.branches ?? []}
            place={
              [book.district, book.governorate].filter(Boolean).join(", ") ||
              [seller.district, seller.governorate].filter(Boolean).join(", ") ||
              "Egypt"
            }
          />
        </div>
      </div>

      {/* A reader who does not want this copy needs a way out of the page that is not Back. */}
      <MoreFromGenre
        locale="en"
        genre={book.genre}
        genreId={genreId}
        genreName={book.genre}
        currentId={book.id}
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

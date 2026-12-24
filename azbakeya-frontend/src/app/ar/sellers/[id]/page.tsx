import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookCard } from "@/components/BookCard";
import { MapPinIcon } from "@/components/icons";
import { SellerTypePill, VerifiedPill } from "@/components/Badges";
import { SellerBranches, SellerContact } from "@/components/SellerContact";
import { liveListingsBySeller, liveSeller } from "@/lib/live";
import { liveLocations } from "@/lib/live-locations";
import { formatDate } from "@/lib/format";
import { JsonLd } from "@/components/JsonLd";
import { buildAlternates, buildBreadcrumbJsonLd, buildOgLocale } from "@/lib/seo";
import { t } from "@/lib/i18n/dictionary";
import { cx, pageTitle, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const seller = await liveSeller(id);
  if (!seller) return { title: t("ar", "seller.notFound"), robots: { index: false, follow: false } };
  const description = seller.bio || `${seller.name} على أزبكية — تصفّح الكتب المعروضة.`;
  return {
    title: seller.name,
    description,
    alternates: buildAlternates(`/sellers/${seller.id}`, `/en/sellers/${seller.id}`, `/sellers/${seller.id}`),
    openGraph: {
      title: seller.name,
      description,
      type: "profile",
      url: `/sellers/${seller.id}`,
      ...buildOgLocale("ar"),
    },
    twitter: { card: "summary", title: seller.name, description },
  };
}

/** How many listings, in the bands Arabic counts in. */
function listingCount(n: number): string {
  if (n === 0) return "لا عروض";
  if (n === 1) return "عرض واحد";
  if (n === 2) return "عرضان";
  if (n <= 10) return `${n} عروض`;
  if (n <= 99) return `${n} عرضًا`;
  return `${n} عرض`;
}

export default async function ArabicSellerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const seller = await liveSeller(id);
  if (!seller) notFound();

  const listings = await liveListingsBySeller(seller.id);
  const places = await liveLocations();
  // The API stores the English name; the reference knows the Arabic one. Same rule as the book page.
  const place = (name: string | null | undefined) => {
    if (!name) return null;
    const district = places.districts.find((d) => d.name === name);
    if (district) return district.nameAr || district.name;
    const governorate = places.governorates.find((g) => g.name === name);
    return governorate?.nameAr || governorate?.name || name;
  };

  const where = [place(seller.district), place(seller.governorate)].filter(Boolean).join("، ");
  // The cards in the grid below get the same Arabic place names the header uses.
  const placeNames = new Map<string, string>();
  for (const district of places.districts) placeNames.set(district.name, district.nameAr || district.name);
  for (const governorate of places.governorates) placeNames.set(governorate.name, governorate.nameAr || governorate.name);
  const joined = seller.joinedAt
    ? `${t("ar", "seller.joined")} ${formatDate(seller.joinedAt, "ar")}`
    : "";

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "أزبكية", url: "/" },
          { name: "تصفّح الكتب", url: "/browse" },
          { name: seller.name, url: `/sellers/${seller.id}` },
        ])}
      />
      <div className="rounded-none bg-white p-6 border border-rule sm:p-8">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-5 sm:flex sm:flex-wrap sm:items-start sm:gap-5">
          <span className="flex size-16 items-center justify-center border border-rule-2 bg-cream-2 font-display text-[20px] text-brown">
            {seller.name.slice(0, 2)}
          </span>

          <div className="min-w-0 sm:flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className={cx(pageTitle, "text-[26px] sm:text-[30px]")}>{seller.name}</h1>
              <SellerTypePill type={seller.type} />
              <VerifiedPill verified={seller.verified} type={seller.type} tone="slate" />
            </div>
            <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-taupe">
              <MapPinIcon size={14} />
              {[where, joined].filter(Boolean).join(" · ")}
            </p>
            {seller.bio && (
              <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-charcoal/85">{seller.bio}</p>
            )}
            {seller.planName && (
              <p className="mt-2 text-[12.5px] text-taupe">
                {t("ar", "seller.plan").replace("{plan}", seller.planName)}
                {seller.planEndsAt
                  ? ` ${t("ar", "seller.planUntil").replace("{date}", formatDate(seller.planEndsAt, "ar"))}`
                  : ""}
              </p>
            )}
          </div>

          <div className="col-span-2 flex flex-wrap gap-2 sm:col-auto">
            <SellerContact sellerId={seller.id} sellerName={seller.name} path={`/sellers/${seller.id}`} />
          </div>
        </div>

        {seller.branches && seller.branches.length > 0 && (
          <div className="mt-6 border-t border-sand/70 pt-5">
            <h2 className="text-[13px] font-semibold text-charcoal">{t("ar", "seller.branches")}</h2>
            <SellerBranches sellerId={seller.id} branches={seller.branches} />
          </div>
        )}
      </div>

      <section className="mt-10">
        <div className="flex items-end justify-between gap-4">
          <h2 className={sectionTitle}>{listingCount(listings.length)}</h2>
          <Link href="/browse" className={cx(pillBase, pillSize.sm, pill.oatmeal)}>
            {t("ar", "seller.browseAll")}
          </Link>
        </div>

        {listings.length === 0 ? (
          <p className="mt-4 rounded-none bg-oatmeal px-5 py-8 text-center text-[13.5px] text-taupe">
            {seller.type === "Bookstore" ? t("ar", "seller.emptyShop") : t("ar", "seller.emptySeller")}
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {listings.map((book) => (
              <BookCard key={book.id} book={book} placeNames={placeNames} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

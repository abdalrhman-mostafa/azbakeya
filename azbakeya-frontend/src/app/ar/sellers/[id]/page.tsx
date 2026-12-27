import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { BookCard } from "@/components/BookCard";
import { ShopSearch } from "@/components/ShopSearch";
import { Storefront } from "@/components/Storefront";
import { MapPinIcon } from "@/components/icons";
import { SellerTypePill, VerifiedPill } from "@/components/Badges";
import { SellerBranches, SellerContact } from "@/components/SellerContact";
import { liveListingsBySeller, liveSeller, liveSellerStockTotal } from "@/lib/live";
import { liveLocations } from "@/lib/live-locations";
import { formatDate } from "@/lib/format";
import { t } from "@/lib/i18n/dictionary";
import { languageAlternates } from "@/lib/seo";
import { cx, pageTitle, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const seller = await liveSeller(id);
  if (!seller) return { title: t("ar", "seller.notFound"), robots: { index: false, follow: false } };
  const path = `/sellers/${id}`;
  return {
    title: seller.name,
    description:
      seller.bio ||
      `${seller.name} يعرض كتبًا مستعملة على أزبكية، في ${seller.governorate}. تواصل معه مباشرة.`,
    alternates: {
      canonical: path,
      languages: languageAlternates(path),
    },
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


/** The window a shop asks for, from the address: `?page=2` is the second one. */
function wantedPage(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export default async function ArabicSellerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string | string[]; q?: string | string[] }>;
}) {
  const { id } = await params;
  const { page, q } = await searchParams;
  const seller = await liveSeller(id);
  if (!seller) notFound();

  // للمتجر عنوان قصير الآن، وهو العنوان المطبوع على ملصقه: هذه الصفحة تحوّل إليه تحويلًا دائمًا.
  if (seller.type === "Bookstore" && seller.slug) permanentRedirect(`/s/${encodeURIComponent(seller.slug)}`);

  // `?q=` يبحث في رفّ هذا البائع وحده، بالحقل نفسه وقاعدة المطابقة نفسها التي يستخدمها بحث الموقع.
  // حجم الرفّ يُسأل عنه منفصلًا حتى يظل العنوان يصف الرفّ لا جواب بحث واحد.
  const query = (Array.isArray(q) ? q[0] : q)?.trim() ?? "";
  const stock = await liveListingsBySeller(seller.id, wantedPage(page), query);
  const shopTotal = query ? await liveSellerStockTotal(seller.id) : stock.total;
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
  // A bookshop gets the storefront, in Arabic, with the same Arabic place names the profile uses.
  if (seller.type === "Bookstore") {
    return <Storefront seller={seller} stock={stock} locale="ar" placeNames={placeNames} />;
  }

  const joined = seller.joinedAt
    ? `${t("ar", "seller.joined")} ${formatDate(seller.joinedAt, "ar")}`
    : "";

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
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
          <h2 className={sectionTitle}>{listingCount(stock.listings.length)}</h2>
          <Link href="/browse" className={cx(pillBase, pillSize.sm, pill.oatmeal)}>
            {t("ar", "seller.browseAll")}
          </Link>
        </div>

        <div className="mt-5">
          <ShopSearch
            action={`/sellers/${seller.id}`}
            query={query}
            shopTotal={shopTotal}
            matches={stock.total}
            locale="ar"
          />
        </div>

        {stock.listings.length === 0 ? (
          query ? null : (
            <p className="mt-4 rounded-none bg-oatmeal px-5 py-8 text-center text-[13.5px] text-taupe">
              {t("ar", "seller.emptySeller")}
            </p>
          )
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {stock.listings.map((book) => (
              <BookCard key={book.id} book={book} placeNames={placeNames} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Storefront } from "@/components/Storefront";
import { liveListingsBySeller, liveSellerBySlug, liveSellerStockTotal } from "@/lib/live";
import { arabicPlaceNames } from "@/lib/live-locations";
import { t } from "@/lib/i18n/dictionary";
import { languageAlternates } from "@/lib/seo";

/**
 * عنوان المتجر القصير: /s/{slug}. هو العنوان الذي يُطبع على الملصق، فهو العنوان المعتمد، وصفحة
 * /sellers/{id} تحوّل إليه. الصفحة نفسها هي صفحة المتجر، وهذا الملف يجيب سؤالًا واحدًا: أي متجر هذا.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const seller = await liveSellerBySlug(slug);
  if (!seller) return { title: t("ar", "seller.notFound"), robots: { index: false, follow: false } };
  const path = `/s/${slug}`;
  return {
    title: seller.name,
    description:
      seller.bio ||
      `${seller.name} يعرض كتبًا مستعملة على أزبكية، في ${seller.governorate}. تواصل معه مباشرة.`,
    alternates: { canonical: path, languages: languageAlternates(path) },
  };
}


/** The window a shop asks for, from the address: `?page=2` is the second one. */
function wantedPage(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export default async function ShopPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string | string[]; q?: string | string[] }>;
}) {
  const { slug } = await params;
  const { page, q } = await searchParams;
  const seller = await liveSellerBySlug(slug);
  if (!seller) notFound();

  // An address the shop has left behind still resolves - the API answers with the shop - and the
  // page sends the reader to the address that is current, so the old sticker keeps working.
  if (seller.slug && seller.slug !== slug) permanentRedirect(`/s/${encodeURIComponent(seller.slug)}`);

  if (!seller.slug) permanentRedirect(`/sellers/${seller.id}`);

  // `?q=` is the shop's own search, and it has to be read here as well as on the English page: the
  // Arabic page did not read it, so the box submitted, the address kept the query, and the shelf
  // answered with the whole catalogue. The shop's size is asked for separately so the line above the
  // shelf keeps describing the shop rather than the answer to one search.
  const query = (Array.isArray(q) ? q[0] : q)?.trim() ?? "";
  const [stock, { names }] = await Promise.all([
    liveListingsBySeller(seller.id, wantedPage(page), query),
    arabicPlaceNames(),
  ]);
  const shopTotal = query ? await liveSellerStockTotal(seller.id) : stock.total;

  return <Storefront seller={seller} stock={stock} locale="ar" placeNames={names} query={query} shopTotal={shopTotal} />;
}

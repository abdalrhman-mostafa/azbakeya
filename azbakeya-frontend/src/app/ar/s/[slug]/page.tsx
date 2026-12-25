import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Storefront } from "@/components/Storefront";
import { liveListingsBySeller, liveSellerBySlug } from "@/lib/live";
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
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const { slug } = await params;
  const { page } = await searchParams;
  const seller = await liveSellerBySlug(slug);
  if (!seller) notFound();

  if (!seller.slug) permanentRedirect(`/sellers/${seller.id}`);

  const [stock, { names }] = await Promise.all([
    liveListingsBySeller(seller.id, wantedPage(page)),
    arabicPlaceNames(),
  ]);

  return <Storefront seller={seller} stock={stock} locale="ar" placeNames={names} />;
}

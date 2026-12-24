import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Storefront } from "@/components/Storefront";
import { liveListingsBySeller, liveSellerBySlug } from "@/lib/live";
import { languageAlternates } from "@/lib/seo";

/**
 * A shop's own address: /s/{slug}. It is the address printed on the sticker, so it is the canonical
 * one, and /sellers/{id} sends people here rather than the other way round. The page itself is the
 * same page the id route renders - this file only answers the question "which shop is this".
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const seller = await liveSellerBySlug(slug);
  if (!seller) return { title: "Shop not found", robots: { index: false, follow: false } };
  const path = `/s/${slug}`;
  return {
    title: seller.name,
    description:
      seller.bio ||
      `${seller.name} lists second-hand books on Azbakeya, in ${seller.governorate}. Contact the seller directly.`,
    alternates: { canonical: `/en${path}`, languages: languageAlternates(path) },
  };
}

export default async function ShopPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const seller = await liveSellerBySlug(slug);
  if (!seller) notFound();

  // A person selling their own books has no shop and so no short address; their page is where they
  // belong, and it is the only place that has one.
  if (!seller.slug) permanentRedirect(`/en/sellers/${seller.id}`);

  const listings = await liveListingsBySeller(seller.id);
  return <Storefront seller={seller} listings={listings} locale="en" />;
}

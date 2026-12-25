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

  // A person selling their own books has no shop and so no short address; their page is where they
  // belong, and it is the only place that has one.
  if (!seller.slug) permanentRedirect(`/en/sellers/${seller.id}`);

  const stock = await liveListingsBySeller(seller.id, wantedPage(page));
  return <Storefront seller={seller} stock={stock} locale="en" />;
}

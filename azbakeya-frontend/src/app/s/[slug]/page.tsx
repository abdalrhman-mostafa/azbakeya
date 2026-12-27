import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Storefront } from "@/components/Storefront";
import { liveListingsBySeller, liveSellerBySlug, liveSellerStockTotal } from "@/lib/live";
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
  searchParams: Promise<{ page?: string | string[]; q?: string | string[] }>;
}) {
  const { slug } = await params;
  const { page, q } = await searchParams;
  const seller = await liveSellerBySlug(slug);
  if (!seller) notFound();

  // A person selling their own books has no shop and so no short address; their page is where they
  // belong, and it is the only place that has one.
  // An address the shop has left behind still resolves - the API answers with the shop - and the
  // page sends the reader to the address that is current, so the old sticker keeps working.
  if (seller.slug && seller.slug !== slug) permanentRedirect(`/en/s/${encodeURIComponent(seller.slug)}`);

  if (!seller.slug) permanentRedirect(`/en/sellers/${seller.id}`);

  // `?q=` is the shop's own search: the same field the site-wide search sends, narrowed to this
  // seller by the API. The shop's size is asked for separately so the shelf line keeps describing
  // the shop rather than the answer to one search.
  const query = (Array.isArray(q) ? q[0] : q)?.trim() ?? "";
  const stock = await liveListingsBySeller(seller.id, wantedPage(page), query);
  const shopTotal = query ? await liveSellerStockTotal(seller.id) : stock.total;
  return <Storefront seller={seller} stock={stock} locale="en" query={query} shopTotal={shopTotal} />;
}

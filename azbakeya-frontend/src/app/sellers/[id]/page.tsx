import type { Metadata } from "next";
import { languageAlternates } from "@/lib/seo";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { BookCard } from "@/components/BookCard";
import { Storefront } from "@/components/Storefront";
import { ShopSearch } from "@/components/ShopSearch";
import { SellerBranches, SellerContact } from "@/components/SellerContact";
import { SellerTypePill, VerifiedPill } from "@/components/Badges";
import { MapPinIcon } from "@/components/icons";
import { liveListingsBySeller, liveSeller, liveSellerStockTotal } from "@/lib/live";
import { formatDate, initials } from "@/lib/format";
import { cx, pageTitle, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";

export async function generateMetadata({
  params,
}: PageProps<"/sellers/[id]">): Promise<Metadata> {
  const { id } = await params;
  const seller = await liveSeller(id);
  if (!seller) return { title: "Seller not found", robots: { index: false, follow: false } };
  const path = `/en/sellers/${id}`;
  return {
    title: seller.name,
    description:
      seller.bio ||
      `${seller.name} lists second-hand books on Azbakeya, in ${seller.governorate}. Contact the seller directly.`,
    alternates: { canonical: path, languages: languageAlternates(`/sellers/${id}`) },
  };
}


/** The window a shop asks for, from the address: `?page=2` is the second one. */
function wantedPage(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export default async function SellerPage({
  params,
  searchParams,
}: PageProps<"/sellers/[id]"> & { searchParams: Promise<{ page?: string | string[]; q?: string | string[] }> }) {
  const { id } = await params;
  const { page, q } = await searchParams;
  const seller = await liveSeller(id);
  if (!seller) notFound();

  // A shop has a short address now, and that is the one on its sticker. The id route sends people
  // there permanently instead of serving the same shop at two addresses.
  if (seller.type === "Bookstore" && seller.slug) permanentRedirect(`/en/s/${encodeURIComponent(seller.slug)}`);

  // `?q=` searches this seller's own shelf. Same field, same matching rule as the site-wide search;
  // the API narrows it to this seller. The shop's size is asked for separately, so the heading keeps
  // describing the shelf rather than the answer to one search.
  const query = (Array.isArray(q) ? q[0] : q)?.trim() ?? "";
  const stock = await liveListingsBySeller(seller.id, wantedPage(page), query);
  const shopTotal = query ? await liveSellerStockTotal(seller.id) : stock.total;

  // A bookshop is not a person with a profile: it gets its own storefront, and the split is the
  // point. Everything below this line is the individual seller's page.
  if (seller.type === "Bookstore") {
    return <Storefront seller={seller} stock={stock} locale="en" />;
  }

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
      <div className="rounded-none bg-white p-6 border border-rule sm:p-8">
        {/* A phone stacks: avatar and name on one row, the bio under them, the contact buttons
            below both. As a wrapping flex row the name column collapsed to a word's width and the
            WhatsApp button sat on top of it. From 640px up this is the same row it always was. */}
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-5 sm:flex sm:flex-wrap sm:items-start sm:gap-5">
          <span className="flex size-16 items-center justify-center border border-rule-2 bg-cream-2 font-display text-[20px] text-brown">
            {initials(seller.name)}
          </span>

          <div className="min-w-0 sm:flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className={cx(pageTitle, "text-[26px] sm:text-[30px]")}>
                {seller.name}
              </h1>
              <SellerTypePill type={seller.type} />
              <VerifiedPill verified={seller.verified} type={seller.type} tone="slate" />
            </div>
            <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-taupe">
              <MapPinIcon size={14} />
              {[[seller.district, seller.governorate].filter(Boolean).join(", "),
                seller.joinedAt ? `Joined ${formatDate(seller.joinedAt)}` : ""]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-charcoal/85">
              {seller.bio}
            </p>
          </div>

          <div className="col-span-2 flex flex-wrap gap-2 sm:col-auto">
            <SellerContact sellerId={seller.id} sellerName={seller.name} path={`/sellers/${seller.id}`} />
          </div>
        </div>

        {seller.branches && seller.branches.length > 0 && (
          <div className="mt-6 border-t border-sand/70 pt-5">
            <h2 className="text-[13px] font-semibold text-charcoal">Branches</h2>
            <SellerBranches sellerId={seller.id} branches={seller.branches} />
          </div>
        )}
      </div>

      <section className="mt-10">
        <div className="flex items-end justify-between gap-4">
          <h2 className={sectionTitle}>
            {stock.listings.length} {stock.listings.length === 1 ? "listing" : "listings"}
          </h2>
          <Link href="/en/browse" className={cx(pillBase, pillSize.sm, pill.oatmeal)}>
            Browse all books
          </Link>
        </div>

        <div className="mt-5">
          <ShopSearch
            action={`/sellers/${seller.id}`}
            query={query}
            shopTotal={shopTotal}
            matches={stock.total}
            locale="en"
          />
        </div>

        {stock.listings.length === 0 ? (
          query ? null : (
            <p className="mt-4 rounded-none bg-oatmeal px-5 py-8 text-center text-[13.5px] text-taupe">
              This seller has nothing listed right now.
            </p>
          )
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {stock.listings.map((book) => (
              <BookCard key={book.id} book={book} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

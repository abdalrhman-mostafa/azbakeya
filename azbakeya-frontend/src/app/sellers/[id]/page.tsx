import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookCard } from "@/components/BookCard";
import { SellerBranches, SellerContact } from "@/components/SellerContact";
import { SellerTypePill, VerifiedPill } from "@/components/Badges";
import { MapPinIcon } from "@/components/icons";
import { liveListingsBySeller, liveSeller } from "@/lib/live";
import { formatDate, initials } from "@/lib/format";
import { JsonLd } from "@/components/JsonLd";
import { buildAlternates, buildBreadcrumbJsonLd, buildOgLocale } from "@/lib/seo";
import { cx, pageTitle, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";

export async function generateMetadata({
  params,
}: PageProps<"/sellers/[id]">): Promise<Metadata> {
  const { id } = await params;
  const seller = await liveSeller(id);
  if (!seller) return { title: "Seller not found", robots: { index: false, follow: false } };
  const description = seller.bio || `${seller.name} on Azbakeya — browse their second-hand books.`;
  return {
    title: seller.name,
    description,
    alternates: buildAlternates(`/en/sellers/${seller.id}`, `/en/sellers/${seller.id}`, `/sellers/${seller.id}`),
    openGraph: {
      title: seller.name,
      description,
      type: "profile",
      url: `/en/sellers/${seller.id}`,
      ...buildOgLocale("en"),
    },
    twitter: { card: "summary", title: seller.name, description },
  };
}

export default async function SellerPage({
  params,
}: PageProps<"/sellers/[id]">) {
  const { id } = await params;
  const seller = await liveSeller(id);
  if (!seller) notFound();

  const listings = await liveListingsBySeller(seller.id);

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
      <JsonLd
        data={buildBreadcrumbJsonLd([
          { name: "Azbakeya", url: "/en" },
          { name: "Browse", url: "/en/browse" },
          { name: seller.name, url: `/en/sellers/${seller.id}` },
        ])}
      />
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
            {seller.planName && (
              <p className="mt-2 text-[12.5px] text-taupe">
                On the {seller.planName} plan
                {seller.planEndsAt ? ` until ${formatDate(seller.planEndsAt)}` : ""}
              </p>
            )}
          </div>

          <div className="col-span-2 flex flex-wrap gap-2 sm:col-auto">
            <SellerContact sellerId={seller.id} sellerName={seller.name} path={`/en/sellers/${seller.id}`} />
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
            {listings.length} {listings.length === 1 ? "listing" : "listings"}
          </h2>
          <Link href="/browse" className={cx(pillBase, pillSize.sm, pill.oatmeal)}>
            Browse all books
          </Link>
        </div>

        {listings.length === 0 ? (
          <p className="mt-4 rounded-none bg-oatmeal px-5 py-8 text-center text-[13.5px] text-taupe">
            {seller.type === "Bookstore"
              ? "This shop has nothing listed right now."
              : "This seller has nothing listed right now."}
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {listings.map((book) => (
              <BookCard key={book.id} book={book} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

import Link from "next/link";
import { BookCard } from "@/components/BookCard";
import { SearchEvent } from "@/components/AnalyticsEvents";
import { FollowStore } from "@/components/FollowStore";
import { ShopSearch } from "@/components/ShopSearch";
import { SellerBranches, SellerContact } from "@/components/SellerContact";
import { VerifiedPill } from "@/components/Badges";
import { tiktokHref, websiteHref } from "@/lib/contact";
import { JsonLd } from "@/components/JsonLd";
import type { BookListing, Seller } from "@/data/types";
import type { SellerStock } from "@/lib/live";
import { count } from "@/lib/i18n/plural";
import { t } from "@/lib/i18n/dictionary";
import { hrefFor, localePath, type Locale } from "@/lib/i18n/locales";
import { qrSvg } from "@/lib/qr";
import { absolute, breadcrumbJsonLd, SITE_URL } from "@/lib/seo";
import { card, cx, pill, pillBase, pillSize } from "@/lib/ui";

/**
 * A bookshop's own page.
 *
 * This is not the profile an individual seller has, and it should not look like one: a shop that
 * prints a QR on a sticker is advertising itself, not its account on a marketplace. So the shop's
 * name is the masthead, the shop's own words are the hero, its stock is the body and its branches
 * are the footer. The one line that says where the page lives sits at the very bottom, small.
 *
 * It is a server component on purpose: the page has to be in the HTML for a crawler, because a shop
 * that gets found on Google from its own page is the reason a shop pays for a plan.
 */
export function Storefront({
  seller,
  stock,
  locale,
  placeNames,
  query = "",
  shopTotal,
}: {
  seller: Seller;
  stock: SellerStock;
  locale: Locale;
  placeNames?: Map<string, string>;
  /** What the reader typed into the shop's own search, and what the shop holds without it. */
  query?: string;
  shopTotal?: number;
}) {
  const { listings, total, page, totalPages } = stock;
  const ar = locale === "ar";
  const tr = (id: Parameters<typeof t>[1]) => t(locale, id);

  // The shop's whole stock, not the window on it: a page that said "24 books" for a shop with 63
  // would be describing a smaller shop than the one the reader is looking at.
  const inShop = shopTotal ?? total;
  const stockLine = ar
    ? count(inShop, {
        one: "كتاب واحد معروض",
        two: "كتابان معروضان",
        few: "{n} كتب معروضة",
        many: "{n} كتابًا معروضًا",
      })
    : `${total} ${total === 1 ? "book" : "books"} in stock`;

  // The API stores English place names; the Arabic page knows the Arabic ones and hands them over.
  const placeName = (name: string) => placeNames?.get(name) ?? name;
  const place =
    [seller.district, seller.governorate].filter(Boolean).map(placeName).join(ar ? "، " : ", ") ||
    (ar ? "مصر" : "Egypt");
  // The short address is what a shop prints and what a person types off a sticker; the id route
  // still answers and redirects here, so a code printed before the change keeps working.
  const shopPath = seller.slug ? `/s/${seller.slug}` : `/sellers/${seller.id}`;
  const shopUrl = `${SITE_URL}${localePath(locale, shopPath)}`;
  const qr = qrSvg(shopUrl, 8, 2);

  return (
    <div className="shell section pb-24">
      <SearchEvent query={query} results={total} where="shop" />
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "BookStore",
            "@id": shopUrl,
            name: seller.name,
            url: shopUrl,
            description: seller.bio || undefined,
            address: { "@type": "PostalAddress", addressRegion: seller.governorate, addressCountry: "EG" },
            ...(seller.verified ? { additionalType: "https://schema.org/Store" } : {}),
            ...(listings.length > 0
              ? {
                  makesOffer: listings.slice(0, 12).map((book) => ({
                    "@type": "Offer",
                    itemOffered: { "@type": "Book", name: book.title, author: book.author },
                    ...(book.priceEgp === null
                      ? {}
                      : { price: book.priceEgp, priceCurrency: "EGP" }),
                    url: absolute(`${localePath(locale, `/books/${book.id}`)}`),
                  })),
                }
              : {}),
          },
          breadcrumbJsonLd([
            { name: "Azbakeya", path: localePath(locale, "/") },
            { name: seller.name, path: shopPath },
          ]),
        ]}
      />

      {/* the masthead: the shop's name, the way a shop signs its own door */}
      <header className="border-b border-rule-2 pb-8">
        <div className="flex flex-wrap items-center gap-2.5">
          <p className="t-label text-muted">{tr("store.label")}</p>
          {seller.verified && <VerifiedPill verified type={seller.type} tone="slate" />}
        </div>
        <h1 className="t-display mt-4 break-words text-brown">{seller.name}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
          <p className="t-meta text-muted">
            {place}
            <span className="mx-1.5">·</span>
            {stockLine}
          </p>
          {/* Following the shop: the number sits beside the button, and both come from the same
              rows, so the page never shows a count the button disagrees with. */}
          <FollowStore
            storeId={seller.id}
            path={shopPath}
            followers={seller.followers ?? 0}
          />
        </div>
      </header>

      <div className="grid-12 mt-10 gap-y-12">
        <div className="lg:col-span-7 lg:border-e lg:border-rule lg:pe-12">
          {seller.bio && <p className="t-prose text-brown-2">{seller.bio}</p>}

          {/* The shop's own places online, in the shop's own line: a site and a TikTok are how a
              shop advertises itself, so they are public like its address, not behind a sign-in. */}
          {(websiteHref(seller.websiteUrl) || tiktokHref(seller.tiktokUrl)) && (
            <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
              {websiteHref(seller.websiteUrl) && (
                <a
                  href={websiteHref(seller.websiteUrl)!}
                  target="_blank"
                  rel="noreferrer noopener"
                  dir="ltr"
                  className="break-all text-brown underline decoration-rule underline-offset-4 hover:text-brown-2"
                >
                  {websiteHref(seller.websiteUrl)!.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                </a>
              )}
              {tiktokHref(seller.tiktokUrl) && (
                <a
                  href={tiktokHref(seller.tiktokUrl)!}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="text-brown underline decoration-rule underline-offset-4 hover:text-brown-2"
                >
                  {tr("contact.tiktok")}
                </a>
              )}
            </p>
          )}

          <div className="mt-6">
            <SellerContact sellerId={seller.id} sellerName={seller.name} path={shopPath} />
          </div>

          {(seller.branches?.length ?? 0) > 0 && (
            <div className="mt-10">
              <h2 className="t-h2 text-brown">{tr("store.visit")}</h2>
              <div className="mt-4">
                <SellerBranches sellerId={seller.id} branches={seller.branches ?? []} />
              </div>
            </div>
          )}
        </div>

        <aside className="lg:col-span-4 lg:col-start-9">
          <div className={cx(card, "p-5")}>
            <p className="t-label text-muted">{tr("store.scan")}</p>
            <div
              className="mt-3 flex justify-center border border-rule bg-cream-2 p-3 [&_svg]:h-auto [&_svg]:w-full"
              // The code is generated here from the shop's own address; nothing is fetched to draw it.
              dangerouslySetInnerHTML={{ __html: qr }}
            />
            <p dir="ltr" className="t-meta mt-3 break-all text-center text-muted">
              {shopUrl.replace(/^https?:\/\//, "")}
            </p>
            <a
              href={`${localePath(locale, `/sellers/${seller.id}/qr`)}?locale=${locale}&size=1024`}
              download
              className={cx(pillBase, pillSize.md, pill.outline, "mt-3 w-full")}
            >
              {tr("store.download")}
            </a>
          </div>
        </aside>
      </div>

      <section className="mt-14 border-t border-rule-2 pt-8">
        <div className="section-head">
          <h2 className="t-h2 text-brown">{tr("store.stock")}</h2>
          <span className="t-label text-muted">{stockLine}</span>
        </div>

        {listings.length === 0 && query.trim() ? (
          <ShopSearch
            action={hrefFor(locale, shopPath)}
            query={query}
            shopTotal={inShop}
            matches={total}
            locale={locale}
          />
        ) : listings.length === 0 ? (
          <p className="t-prose mt-4 text-muted">{tr("store.empty")}</p>
        ) : (
          <>
            <ShopSearch
              action={hrefFor(locale, shopPath)}
              query={query}
              shopTotal={inShop}
              matches={total}
              locale={locale}
            />

            <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">
              {listings.map((book) => (
                <BookCard key={book.id} book={book} placeNames={placeNames} />
              ))}
            </div>
          </>
        )}

        {/* A plain link, not a button: the next window is a page of its own, so it works with no
            JavaScript, can be shared, and is one more thing a crawler can follow. */}
        {totalPages > 1 && (
          <nav className="mt-10 flex items-center justify-between gap-4 border-t border-rule pt-5" aria-label={tr("store.pages")}>
            {page > 1 ? (
              <Link
                href={`${hrefFor(locale, shopPath)}?page=${page - 1}${query ? `&q=${encodeURIComponent(query)}` : ""}`}
                rel="prev"
                className="flex min-h-11 items-center text-[13px] text-brown-2 underline decoration-rule underline-offset-4 hover:text-brown"
              >
                {tr("store.previous")}
              </Link>
            ) : (
              <span />
            )}
            <span className="t-meta text-muted">
              {tr("store.pageOf").replace("{page}", String(page)).replace("{pages}", String(totalPages))}
            </span>
            {page < totalPages ? (
              <Link
                href={`${hrefFor(locale, shopPath)}?page=${page + 1}${query ? `&q=${encodeURIComponent(query)}` : ""}`}
                rel="next"
                className="flex min-h-11 items-center text-[13px] font-medium text-brown underline decoration-rule underline-offset-4 hover:text-brown-2"
              >
                {tr("store.moreBooks")}
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </section>

      {/* the one line that says where this page lives, kept small: the shop is the subject */}
      <p className="t-meta mt-14 border-t border-rule pt-5 text-muted">
        {tr("store.onAzbakeya")}{" "}
        <Link href={hrefFor(locale, "/")} className="underline decoration-rule underline-offset-2 hover:text-brown">
          azbakeya.com
        </Link>
      </p>
    </div>
  );
}

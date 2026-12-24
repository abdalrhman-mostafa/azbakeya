import type { Metadata } from "next";
import type { BookListing } from "@/data/types";
import type { BrowseParams } from "@/lib/browse";

export const SITE_URL = "https://azbakeya.com";

export type SeoLocale = "ar" | "en";

/** Canonical + hreflang alternates. `x-default` always points to the Arabic URL. */
export function buildAlternates(
  canonicalPath: string,
  enPath?: string,
  arPath?: string,
): Metadata["alternates"] {
  const alternates: NonNullable<Metadata["alternates"]> = {
    canonical: canonicalPath,
  };
  if (enPath && arPath) {
    alternates.languages = {
      ar: arPath,
      en: enPath,
      "x-default": arPath,
    };
  }
  return alternates;
}

/** OpenGraph locale metadata with alternate locale when both languages exist. */
export function buildOgLocale(locale: SeoLocale, hasBoth = true) {
  return {
    locale: locale === "ar" ? "ar_EG" : "en_US",
    ...(hasBoth ? { alternateLocale: [locale === "ar" ? "en_US" : "ar_EG"] } : {}),
  };
}

/**
 * Faceted browse crawl policy (consistent across /browse and /en/browse):
 * - Unfiltered browse, single `genre`, or single `governorate` (no other facets/sort/page):
 *   index, follow, canonical to that clean URL.
 * - Non-content modifiers (`sort`, `page`, `listingType`, `sellerType`, `language`) without
 *   search/price/condition/district: index, follow, canonical to the unfiltered browse URL.
 * - Search query (`q`), price range (`min`/`max`), `condition`, `district`, or multi-facet
 *   combinations: noindex, follow, canonical to the unfiltered browse URL.
 */
export function browseMetadataPolicy(
  basePath: "/browse" | "/en/browse",
  params: BrowseParams,
): { canonical: string; robots: { index: boolean; follow: boolean } } {
  const has = (v?: string) => Boolean(v && v.trim().length > 0);
  const genreOnly = has(params.genre) && !has(params.governorate) && !has(params.district) &&
    !has(params.q) && !has(params.min) && !has(params.max) && !has(params.condition) &&
    !has(params.language) && !has(params.listingType) && !has(params.sellerType) &&
    !has(params.sort) && (!has(params.page) || params.page === "1");

  const govOnly = has(params.governorate) && !has(params.genre) && !has(params.district) &&
    !has(params.q) && !has(params.min) && !has(params.max) && !has(params.condition) &&
    !has(params.language) && !has(params.listingType) && !has(params.sellerType) &&
    !has(params.sort) && (!has(params.page) || params.page === "1");

  if (genreOnly) {
    return {
      canonical: `${basePath}?genre=${encodeURIComponent(params.genre!.trim())}`,
      robots: { index: true, follow: true },
    };
  }
  if (govOnly) {
    return {
      canonical: `${basePath}?governorate=${encodeURIComponent(params.governorate!.trim())}`,
      robots: { index: true, follow: true },
    };
  }

  const hasLowValueFacet =
    has(params.q) ||
    has(params.min) ||
    has(params.max) ||
    has(params.condition) ||
    has(params.district) ||
    (has(params.genre) && has(params.governorate));

  if (hasLowValueFacet) {
    return {
      canonical: basePath,
      robots: { index: false, follow: true },
    };
  }

  return {
    canonical: basePath,
    robots: { index: true, follow: true },
  };
}

/**
 * Generated book meta description from structured listing facts ONLY (never the seller's raw note).
 */
export function buildBookMetaDescription(book: BookListing, locale: SeoLocale = "en"): string {
  const priceText =
    book.priceEgp === null
      ? locale === "ar"
        ? "للتبادل فقط"
        : "exchange only"
      : locale === "ar"
        ? `${book.priceAsEntered} ج.م`
        : `${book.priceAsEntered} EGP`;

  if (locale === "ar") {
    const title = book.titleAr || book.title;
    const author = book.authorAr || book.author;
    return `${title} — ${author}. الحالة: ${book.condition}. السعر: ${priceText}. متوفر على أزبكية.`;
  }

  return `${book.title} by ${book.author}. Condition: ${book.condition}. Price: ${priceText}. Available on Azbakeya.`;
}

export function buildWebSiteJsonLd(locale: SeoLocale) {
  const isAr = locale === "ar";
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: isAr ? "أزبكية" : "Azbakeya",
    url: isAr ? SITE_URL : `${SITE_URL}/en`,
    inLanguage: isAr ? "ar" : "en",
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${SITE_URL}${isAr ? "/browse" : "/en/browse"}?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

export function buildBreadcrumbJsonLd(items: { name: string; url: string }[]) {
  if (items.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: item.url.startsWith("http") ? item.url : `${SITE_URL}${item.url}`,
    })),
  };
}

const SCHEMA_CONDITION: Record<string, string> = {
  New: "https://schema.org/NewCondition",
  "Like New": "https://schema.org/UsedCondition",
  Good: "https://schema.org/UsedCondition",
  Acceptable: "https://schema.org/UsedCondition",
};

/**
 * Emits schema.org Book JSON-LD only when all required fields (title, author, url) are present.
 * Includes Product-style Offer when a numeric price exists.
 */
export function buildBookJsonLd(
  book: BookListing,
  sellerName: string,
  ogImageUrl: string,
) {
  const title = book.title?.trim();
  const author = book.author?.trim();
  if (!title || !author || !book.id) return null;

  const pageUrl = `${SITE_URL}/books/${book.id}`;
  const jsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Book",
    name: title,
    author: {
      "@type": "Person",
      name: author,
    },
    url: pageUrl,
    image: ogImageUrl,
    description: buildBookMetaDescription(book, "en"),
  };

  if (book.isbn) jsonLd.isbn = book.isbn;
  if (book.language) jsonLd.inLanguage = book.language;
  if (book.publisher) jsonLd.publisher = { "@type": "Organization", name: book.publisher };
  if (book.pageCount) jsonLd.numberOfPages = book.pageCount;

  if (book.priceEgp !== null && Number.isFinite(book.priceEgp)) {
    jsonLd.offers = {
      "@type": "Offer",
      price: book.priceEgp,
      priceCurrency: "EGP",
      availability:
        book.status === "Active"
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
      itemCondition: SCHEMA_CONDITION[book.condition] ?? "https://schema.org/UsedCondition",
      url: pageUrl,
      seller: {
        "@type": "Person",
        name: sellerName || "Individual seller",
      },
    };
  }

  return jsonLd;
}

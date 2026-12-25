/**
 * What the site tells a search engine about itself, in one place.
 *
 * Every public page carries the same three things: the address it should be read at, the same page
 * in the other language, and a sentence a crawler can print when it does not run the page. Keeping
 * the address and the alternate set here means a new page cannot be added with one of them missing.
 */
import type { BookListing } from "@/data/types";
import type { BrowseParams } from "@/lib/browse";
import { t } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { CONDITION_WORD } from "@/lib/i18n/words";

export const SITE_URL = "https://azbakeya.com";
export const SITE_NAME = "Azbakeya";
/** The Arabic name, which is the name people search for and the name the site answers to. */
export const SITE_NAME_AR = "أزبكية";

/**
 * The hreflang set for a page that exists in both languages. Arabic is the default the site points
 * a reader with no language preference at, so it is also the x-default.
 */
export function languageAlternates(path: string) {
  const en = path === "/" ? "/en" : `/en${path}`;
  return { ar: path, en, "x-default": path };
}

/** The absolute address of a path, for the places that need one: sitemaps and structured data. */
export function absolute(path: string): string {
  return path.startsWith("http") ? path : `${SITE_URL}${path}`;
}

/**
 * A listing's description, written for a search result instead of copied from the seller's note.
 * Sellers fill that field with whatever they like, and it is often a few characters long; a
 * composed sentence always says what the page is, in the language of the page.
 */
export function listingDescription(book: BookListing, locale: Locale): string {
  const condition = t(locale, CONDITION_WORD[book.condition]);

  if (locale === "ar") {
    // "نسخة" is feminine, so the badge's masculine label cannot be dropped in beside it.
    const agreed = ARABIC_CONDITION[book.condition] ?? condition;
    const price =
      book.priceEgp === null
        ? "معروضة للتبادل"
        : `معروضة بـ${book.priceEgp} جنيهًا`;
    // The governorate arrives from the API in English, which has no place in an Arabic sentence.
    return `${book.title} لـ${book.author}: نسخة ${agreed} ${price} على أزبكية. تواصل مع صاحب الكتاب مباشرة.`;
  }

  const price =
    book.priceEgp === null ? "listed for exchange" : `listed for ${book.priceEgp} EGP`;
  return `${book.title} by ${book.author}: a ${condition.toLowerCase()} copy ${price} in ${book.governorate}. Contact the seller directly on Azbakeya.`;
}

/** The condition as it agrees with "نسخة", which the badge label does not have to. */
const ARABIC_CONDITION: Partial<Record<BookListing["condition"], string>> = {
  New: "جديدة",
  "Like New": "شبه جديدة",
  Good: "جيدة",
  Acceptable: "مقبولة",
};

/** The schema.org condition that matches the site's own badge. */
function itemCondition(book: BookListing): string {
  return book.condition === "New"
    ? "https://schema.org/NewCondition"
    : "https://schema.org/UsedCondition";
}

/**
 * The site itself: its name in both languages, and the search box a crawler can point at. This is
 * what lets a result show "Azbakeya" as the site rather than a bare address.
 */
export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    name: SITE_NAME,
    alternateName: SITE_NAME_AR,
    url: `${SITE_URL}/`,
    inLanguage: ["ar", "en"],
    publisher: { "@id": `${SITE_URL}/#organization` },
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${SITE_URL}/browse?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

/** The organisation behind the site, so the brand has an entity of its own to attach to. */
export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: SITE_NAME,
    alternateName: SITE_NAME_AR,
    url: `${SITE_URL}/`,
    logo: `${SITE_URL}/og/azbakeya-mark.png`,
    description:
      "Azbakeya is Egypt's second-hand book marketplace: books listed by their owners and by bookshops, sold directly, in Arabic and English.",
    areaServed: { "@type": "Country", name: "Egypt" },
  };
}

/**
 * One listing as a book for sale. The offer is only written when the seller set a price: an
 * exchange has no price, and an offer with no price is worse than no offer at all.
 */
export function bookJsonLd(book: BookListing, sellerName: string, locale: Locale) {
  const path = locale === "ar" ? `/books/${book.id}` : `/en/books/${book.id}`;
  const url = absolute(path);

  return {
    "@context": "https://schema.org",
    "@type": "Book",
    "@id": url,
    name: book.title,
    ...(book.titleAr && book.titleAr !== book.title ? { alternateName: book.titleAr } : {}),
    author: { "@type": "Person", name: book.author },
    inLanguage: book.language === "Arabic" ? "ar" : book.language === "English" ? "en" : undefined,
    url,
    ...(book.coverUrl ? { image: absolute(book.coverUrl) } : {}),
    description: listingDescription(book, locale),
    ...(book.pageCount ? { numberOfPages: book.pageCount } : {}),
    ...(book.publisher ? { publisher: { "@type": "Organization", name: book.publisher } } : {}),
    ...(book.priceEgp === null
      ? {}
      : {
          offers: {
            "@type": "Offer",
            url,
            price: book.priceEgp,
            priceCurrency: "EGP",
            itemCondition: itemCondition(book),
            availability:
              book.status === "Active"
                ? "https://schema.org/InStock"
                : "https://schema.org/OutOfStock",
            seller: {
              "@type": book.sellerType === "Bookstore" ? "Organization" : "Person",
              name: sellerName,
            },
          },
        }),
  };
}

/** Where a page sits, for the trail a search result prints under the title. */
export function breadcrumbJsonLd(
  trail: { name: string; path: string }[],
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absolute(item.path),
    })),
  };
}

/** A guide page: an article with a headline, a date and a language. */
export function articleJsonLd(input: {
  headline: string;
  description: string;
  path: string;
  locale: Locale;
  published: string;
  modified: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: input.headline,
    description: input.description,
    inLanguage: input.locale,
    mainEntityOfPage: { "@type": "WebPage", "@id": absolute(input.path) },
    datePublished: input.published,
    dateModified: input.modified,
    publisher: { "@id": `${SITE_URL}/#organization` },
    about: { "@type": "Place", name: SITE_NAME_AR },
  };
}

/** The questions a guide answers, so a result can open them without a click. */
export function faqJsonLd(items: { question: string; answer: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
}

/**
 * What a browse page should tell a crawler.
 *
 * A catalogue filtered by genre or by governorate is a real page and worth indexing; the same page
 * filtered by a search box, a price range or a district is one of thousands and is not. So the
 * canonical is the cleanest form of the page and the rest carry noindex, follow: a crawler does not
 * index them, but it still walks the books on them.
 */
export function browseMetadataPolicy(
  basePath: string,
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
    return { canonical: `${basePath}?genre=${encodeURIComponent(params.genre!.trim())}`, robots: { index: true, follow: true } };
  }
  if (govOnly) {
    return { canonical: `${basePath}?governorate=${encodeURIComponent(params.governorate!.trim())}`, robots: { index: true, follow: true } };
  }

  const hasLowValueFacet =
    has(params.q) || has(params.min) || has(params.max) || has(params.condition) ||
    has(params.district) || (has(params.genre) && has(params.governorate));

  return hasLowValueFacet
    ? { canonical: basePath, robots: { index: false, follow: true } }
    : { canonical: basePath, robots: { index: true, follow: true } };
}

import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import { JsonLd } from "@/components/JsonLd";
import { LocaleDocument } from "@/components/LocaleDocument";
import { LocaleProvider } from "@/components/LocaleProvider";
import { SiteNav } from "@/components/SiteNav";
import { Analytics } from "@/components/Analytics";
import { SkipLink } from "@/components/SkipLink";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteFooterGate } from "@/components/SiteFooterGate";
import { ownsScreen } from "@/lib/chrome";
import { SessionProvider } from "@/components/session";
import { LanguageSync } from "@/components/LanguageSync";
import { FavoritesProvider } from "@/components/favorites-store";
import { NotificationsProvider } from "@/components/notifications-store";
import { organizationJsonLd, websiteJsonLd } from "@/lib/seo";

/**
 * Search Console's proof that the site is ours. The token comes from the host's environment and the
 * tag is printed only when one is set, so a deployment that has none serves no empty meta tag.
 */
function siteVerification(): Metadata["verification"] {
  const google = process.env.GOOGLE_SITE_VERIFICATION?.trim();
  return google ? { google } : undefined;
}

/** One card for every page that does not draw its own: a link to the site shows the shop, not a blank box. */
const OG_IMAGE = "/og/azbakeya.png";

export const metadata: Metadata = {
  title: {
    default: "Azbakeya — Give Books a Second Life",
    template: "%s · Azbakeya",
  },
  description:
    "Azbakeya is Egypt's second-hand book marketplace. Discover pre-loved books, contact sellers directly, and list your own books for free.",
  metadataBase: new URL("https://azbakeya.com"),
  verification: siteVerification(),
  openGraph: {
    title: "Azbakeya — Give Books a Second Life",
    description:
      "Discover pre-loved books, find hidden gems, and give your old favorites a new home.",
    type: "website",
    url: "/",
    siteName: "Azbakeya",
    locale: "en_GB",
    images: [
      {
        url: OG_IMAGE,
        width: 1200,
        height: 630,
        alt: "Azbakeya, the second-hand book market of Cairo, online",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Azbakeya — Give Books a Second Life",
    description:
      "Discover pre-loved books, find hidden gems, and give your old favorites a new home.",
    images: [OG_IMAGE],
  },
};

export const viewport: Viewport = {
  themeColor: "#f1e9db",
};

// The footer's contact channels come from the host's environment, so the pages that carry the
// footer are rendered per request rather than baked at build time: setting a channel on the server
// then shows up on the next page load instead of waiting for the next image.
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The path decides the document's language, not a client effect: a document that says "en" on an
  // Arabic page lays out its header, nav and footer left to right whatever the page body says.
  const requestHeaders = await headers();
  // The middleware decides the language and passes it down: Arabic now lives at the bare paths, so
  // the address alone no longer says which language a reader asked for.
  const locale: "ar" | "en" = requestHeaders.get("x-locale") === "en" ? "en" : "ar";
  // The conversation page owns the whole screen: its composer sits on the bottom edge of the card,
  // and the footer came up underneath it, so a reader scrolled past the thread into the site's
  // links. Every other page keeps the footer.
  // The same rule the client gate applies on every navigation, from one function, so the first paint
  // and every page after it cannot disagree.
  const pathname = requestHeaders.get("x-pathname") ?? "/";
  const showsFooter = !ownsScreen(pathname);


  return (
    <html lang={locale} dir={locale === "ar" ? "rtl" : "ltr"} className="h-full">
      <head>
        <link rel="stylesheet" href="/fonts.css" />
        <link
          rel="preload"
          href="/fonts/f7.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body className="flex min-h-full flex-col bg-cream text-brown">
        {/* The site and the organisation behind it, on every page: a crawler that lands on a book
            still learns whose book it is and what the site is for. */}
        <JsonLd data={[websiteJsonLd(), organizationJsonLd()]} />
        <SessionProvider>
          <LocaleProvider locale={locale}>
          <LanguageSync />
          <NotificationsProvider>
          <FavoritesProvider>
            <Analytics />
            <LocaleDocument />
            <SkipLink />
            <SiteNav />
            <main id="main" className="flex-1">
              {children}
            </main>
            {showsFooter && (
              <SiteFooterGate>
                <SiteFooter />
              </SiteFooterGate>
            )}
          </FavoritesProvider>
          </NotificationsProvider>
          </LocaleProvider>
        </SessionProvider>
      </body>
    </html>
  );
}

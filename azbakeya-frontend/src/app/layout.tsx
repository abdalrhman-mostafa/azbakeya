import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import "./globals.css";
import { LocaleDocument } from "@/components/LocaleDocument";
import { SiteNav } from "@/components/SiteNav";
import { SkipLink } from "@/components/SkipLink";
import { SiteFooter } from "@/components/SiteFooter";
import { SessionProvider } from "@/components/session";
import { LanguageSync } from "@/components/LanguageSync";
import { FavoritesProvider } from "@/components/favorites-store";
import { NotificationsProvider } from "@/components/notifications-store";

export const metadata: Metadata = {
  title: {
    default: "Azbakeya — Give Books a Second Life",
    template: "%s · Azbakeya",
  },
  description:
    "Azbakeya is Egypt's second-hand book marketplace. Discover pre-loved books, contact sellers directly, and list your own books for free.",
  metadataBase: new URL("https://azbakeya.com"),
  openGraph: {
    title: "Azbakeya — Give Books a Second Life",
    description:
      "Discover pre-loved books, find hidden gems, and give your old favorites a new home.",
    type: "website",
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
  const h = await headers();
  const pathname = h.get("x-pathname") ?? "/";
  const localeHeader = h.get("x-locale");
  const locale = localeHeader === "en" || pathname === "/en" || pathname.startsWith("/en/") ? "en" : "ar";
  const initialHasSession = (await cookies()).has("azb_session");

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
        <SessionProvider initialHasSession={initialHasSession}>
          <LanguageSync />
          <NotificationsProvider>
          <FavoritesProvider>
            <LocaleDocument />
            <SkipLink />
            <SiteNav />
            <main id="main" className="flex-1">
              {children}
            </main>
            <SiteFooter />
          </FavoritesProvider>
          </NotificationsProvider>
        </SessionProvider>
      </body>
    </html>
  );
}

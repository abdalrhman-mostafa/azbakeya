import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SiteNav } from "@/components/SiteNav";
import { SiteFooter } from "@/components/SiteFooter";
import { SessionProvider } from "@/components/session";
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

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" dir="ltr" className="h-full">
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
        <SessionProvider>
          <NotificationsProvider>
          <FavoritesProvider>
            <a
              href="#main"
              className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-100 focus:border focus:border-brown focus:bg-cream-2 focus:px-4 focus:py-3 focus:text-[11px] focus:tracking-[0.2em] focus:uppercase"
            >
              Skip to content
            </a>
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

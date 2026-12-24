"use client";

import { usePathname } from "next/navigation";
import { pathWithoutLocale, type Locale } from "@/lib/i18n/locales";
import { useServerLocale } from "@/components/LocaleProvider";

/**
 * Which language the page being looked at is in.
 * Arabic is the default at bare paths (/); English lives under /en.
 */
export function useLocale(): Locale {
  // The server's answer first: it is the one the document was rendered with, and it is the only one
  // that knows a page served at a bare address in English (/admin, /sell/photo) is English.
  const fromServer = useServerLocale();
  const pathname = usePathname() || "/";
  if (fromServer) return fromServer;
  if (pathname === "/en" || pathname.startsWith("/en/")) return "en";
  return "ar";
}

/** The same path in the other language, for the switch. */
export function useOtherLocalePath(): { locale: Locale; href: string } {
  const pathname = usePathname() || "/";
  const { locale, path } = pathWithoutLocale(pathname);
  if (locale === "en") return { locale: "ar", href: path };
  return { locale: "en", href: path === "/" ? "/en" : `/en${path}` };
}

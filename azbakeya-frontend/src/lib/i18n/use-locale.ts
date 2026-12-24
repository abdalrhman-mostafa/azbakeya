"use client";

import { usePathname } from "next/navigation";
import { pathWithoutLocale, type Locale } from "@/lib/i18n/locales";

/**
 * Which language the page being looked at is in.
 * Arabic is the default at bare paths (/); English lives under /en.
 */
export function useLocale(): Locale {
  const pathname = usePathname() || "/";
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

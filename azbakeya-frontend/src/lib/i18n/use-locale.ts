"use client";

import { usePathname } from "next/navigation";
import { isLocale, pathWithoutLocale, type Locale } from "@/lib/i18n/locales";

/**
 * Which language the page being looked at is in. The chrome lives in one root layout for both
 * languages, so it reads the locale off the path rather than being handed it: /ar and everything
 * under it is Arabic, everything else is English until the default flips.
 */
export function useLocale(): Locale {
  const pathname = usePathname() || "/";
  const first = pathname.split("/")[1] || "";
  return isLocale(first) ? first : "en";
}

/** The same path in the other language, for the switch. */
export function useOtherLocalePath(): { locale: Locale; href: string } {
  const pathname = usePathname() || "/";
  const { locale, path } = pathWithoutLocale(pathname);
  if (locale === "ar") return { locale: "en", href: path };
  return { locale: "ar", href: path === "/" ? "/ar" : `/ar${path}` };
}

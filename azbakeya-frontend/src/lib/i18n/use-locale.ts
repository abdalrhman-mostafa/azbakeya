"use client";

import { usePathname } from "next/navigation";
import { hasTranslation, pathWithoutLocale, type Locale } from "@/lib/i18n/locales";
import { useServerLocale } from "@/components/LocaleProvider";

/**
 * Which language the page being looked at is in.
 * Arabic is the default at bare paths (/); English lives under /en.
 */
export function useLocale(): Locale {
  // Both hooks run on every render, before anything branches: a hook that is skipped on one path
  // and called on another is the one thing React will not forgive.
  const fromServer = useServerLocale();
  const pathname = usePathname() || "/";
  const fromPath: Locale = pathname === "/en" || pathname.startsWith("/en/") ? "en" : "ar";

  // A translated route carries its language in the address, and the address is the only thing that
  // is still true after the reader has moved: the server's answer describes the page that was
  // rendered, and the layout it came from is not rendered again when a link changes the address. So
  // the address wins wherever it has an answer.
  if (hasTranslation(pathname)) return fromPath;

  // An English-only page at a bare address (/admin, /sell/photo, /dashboard/store) has no language
  // in its address, so the server's answer is the only one there is.
  return fromServer ?? fromPath;
}

/** The same path in the other language, for the switch. */
export function useOtherLocalePath(): { locale: Locale; href: string } {
  const pathname = usePathname() || "/";
  const { locale, path } = pathWithoutLocale(pathname);
  if (locale === "en") return { locale: "ar", href: path };
  return { locale: "en", href: path === "/" ? "/en" : `/en${path}` };
}

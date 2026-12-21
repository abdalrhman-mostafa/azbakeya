"use client";

import { useEffect } from "react";
import { useLocale } from "@/lib/i18n/use-locale";

/**
 * The root layout is one layout for both languages, so it can only carry one lang and one dir.
 * This puts the right ones on <html> for the page that is in Arabic, and puts them back when you
 * leave. When the default flips and the two root layouts split, this goes away.
 */
export function LocaleDocument({ locale: given }: { locale?: "ar" | "en" } = {}) {
  const pathLocale = useLocale();
  const locale = given ?? pathLocale;

  useEffect(() => {
    const root = document.documentElement;
    const previousLang = root.lang;
    const previousDir = root.dir;
    root.lang = locale;
    root.dir = locale === "ar" ? "rtl" : "ltr";
    return () => {
      root.lang = previousLang;
      root.dir = previousDir;
    };
  }, [locale]);
  return null;
}

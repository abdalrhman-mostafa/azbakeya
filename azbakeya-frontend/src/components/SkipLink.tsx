"use client";

import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";

/** The first thing a keyboard reaches: one link past the chrome, in the reader's language. */
export function SkipLink() {
  const locale = useLocale();

  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-100 focus:border focus:border-brown focus:bg-cream-2 focus:px-4 focus:py-3 focus:text-[11px] focus:tracking-[0.2em] uppercase"
    >
      {t(locale, "a11y.skip")}
    </a>
  );
}

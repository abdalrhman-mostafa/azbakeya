"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Locale } from "@/lib/i18n/locales";

/**
 * The language the server rendered this page in, handed down to everything on it.
 *
 * The address alone no longer says which language a reader asked for: Arabic lives at the bare
 * paths and English under /en, but a few pages exist in one language only and are served at a bare
 * address (/admin, /sell/photo, /dashboard/store). Read from the address, those pages looked
 * Arabic to every component on them, so the console drew its labels in Arabic and the document
 * flipped to right-to-left a moment after it had been sent left-to-right. The middleware already
 * decides the language and passes it in x-locale; this carries that same answer to the client, so
 * there is one answer per page and the address is only the fallback.
 */
const PageLocale = createContext<Locale | null>(null);

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <PageLocale.Provider value={locale}>{children}</PageLocale.Provider>;
}

/** The language the page was rendered in, or null where there is no provider (tests, storybook). */
export function useServerLocale(): Locale | null {
  return useContext(PageLocale);
}

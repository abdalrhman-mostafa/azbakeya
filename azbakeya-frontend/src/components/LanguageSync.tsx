"use client";

/**
 * Keeps the account's language following the reader.
 *
 * Email has to pick a language, and the account carries the answer rather than the page that
 * happened to trigger a message. So when a signed-in reader uses the other language, the account
 * learns it here, once per language per browser session.
 */
import { useEffect } from "react";
import { apiMutate } from "@/lib/api";
import { useSession } from "@/components/session";
import { useLocale } from "@/lib/i18n/use-locale";

export function LanguageSync() {
  const { user, hydrated, accountLanguage } = useSession();
  const locale = useLocale();

  useEffect(() => {
    if (!hydrated || !user || !accountLanguage || accountLanguage === locale) return;

    // One attempt per language per browser session: the write is idempotent, and a page load is
    // not the place to repeat it.
    const key = `azb-language-synced-${locale}`;
    if (window.sessionStorage.getItem(key) === "1") return;

    apiMutate("/api/auth/me/language", "PUT", { language: locale })
      .then(() => window.sessionStorage.setItem(key, "1"))
      .catch(() => {
        // A language that could not be stored costs nothing a reader can see: the next page load
        // tries again, and their mail simply keeps the language it already had.
      });
  }, [hydrated, user, accountLanguage, locale]);

  return null;
}

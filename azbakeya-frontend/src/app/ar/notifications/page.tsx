import type { Metadata } from "next";
import { NotificationsClient } from "@/components/NotificationsClient";
import { pageTitle } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";

export const metadata: Metadata = {
  title: { absolute: "الإشعارات — أزبكية" },
  description: "رسائل جديدة، وعروض تبادل، وأي تغيير على عروضك.",
  alternates: {
    canonical: "/ar/notifications",
    languages: { ar: "/ar/notifications", en: "/notifications", "x-default": "/ar/notifications" },
  },
};

export default function ArabicNotificationsPage() {
  return (
    <div className="mx-auto max-w-[820px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>{t("ar", "notifPage.title")}</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        {t("ar", "notifPage.lead")}
      </p>
      <div className="mt-6">
        <NotificationsClient />
      </div>
    </div>
  );
}

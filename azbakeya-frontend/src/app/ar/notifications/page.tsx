import type { Metadata } from "next";
import Link from "next/link";
import { NotificationsClient } from "@/components/NotificationsClient";
import { PushOptIn } from "@/components/PushOptIn";
import { pageTitle } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";

export const metadata: Metadata = {
  title: { absolute: "الإشعارات — أزبكية" },
  description: "رسائل جديدة، وعروض تبادل، وأي تغيير على عروضك.",
  alternates: {
    canonical: "/notifications",
    languages: { ar: "/notifications", en: "/en/notifications", "x-default": "/notifications" },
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
        {/* The VAPID public key is read from the environment when this page is rendered, not baked
            into the bundle at build time: the same image can be deployed against another key pair
            without a rebuild. It is public by design; the private half never leaves the API. */}
        <PushOptIn vapidPublicKey={process.env.VAPID_PUBLIC_KEY ?? null} />
      </div>

      {/* The bell on a phone comes straight here, so the guide has to be reachable from this page
          too and not only from the menu a desk shows. */}
      <p className="mt-8 border-t border-rule pt-4 text-[12.5px] leading-relaxed text-taupe">
        جديد على أزبكية؟{" "}
        <Link href="/guide" className="font-semibold text-brown underline">
          {t("ar", "guide.menu")}
        </Link>
        .
      </p>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StoreManager } from "@/components/StoreManager";
import { StoreIcon } from "@/components/icons";
import { apiGetServer } from "@/lib/api-server";
import { liveLocations } from "@/lib/live-locations";
import { liveMyStore } from "@/lib/live-store";
import { cx, pageTitle, pill, pillBase, pillSize } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";

export const metadata: Metadata = {
  title: { absolute: "ملف المكتبة — أزبكية" },
  description: "بيانات مكتبتك وفروعها، وهي نفسها التي يراها المشترون في صفحتك العامة.",
  alternates: {
    canonical: "/dashboard/store",
    languages: { ar: "/dashboard/store", en: "/en/dashboard/store", "x-default": "/dashboard/store" },
  },
  robots: { index: false, follow: false },
};

type StoreAccount = {
  id: string;
  fullName: string;
  accountType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN";
  whatsappNumber: string | null;
};

export default async function ArabicStorePage() {
  const me = await apiGetServer<{ user: StoreAccount }>("/api/auth/me");
  if (!me) redirect("/login?next=/dashboard/store");

  // There is no upgrade path from an individual account to a bookstore one, so this page says
  // what the account is rather than showing a store manager that belongs to nobody.
  if (me.user.accountType !== "BOOKSTORE") {
    return (
      <div className="mx-auto max-w-[720px] px-4 py-10 sm:px-6">
        <h1 className={pageTitle}>{t("ar", "storePage.title")}</h1>
        <div className="mt-6 border border-rule bg-white p-6 sm:p-8">
          <span className="flex size-12 items-center justify-center bg-oatmeal text-brown">
            <StoreIcon size={22} />
          </span>
          <h2 className="mt-3 font-display text-[20px] font-semibold text-brown">
            {t("ar", "storePage.notBookstoreTitle")}
          </h2>
          <p className="mt-2 max-w-md text-[13.5px] leading-relaxed text-taupe">
            {t("ar", "storePage.notBookstoreBody").replace("{name}", me.user.fullName)}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/profile" className={cx(pillBase, pillSize.md, pill.accent)}>
              {t("ar", "storePage.goProfile")}
            </Link>
            <Link href="/dashboard" className={cx(pillBase, pillSize.md, pill.oatmeal)}>
              {t("ar", "storePage.backListings")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const [store, locations] = await Promise.all([liveMyStore(), liveLocations()]);

  return (
    <div className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={pageTitle}>{t("ar", "storePage.title")}</h1>
          <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
            {t("ar", "storePage.intro")}
          </p>
        </div>
        <Link
          href={`/sellers/${me.user.id}`}
          className={cx(pillBase, pillSize.md, pill.oatmeal)}
        >
          {t("ar", "storePage.viewPublic")}
        </Link>
      </div>

      <div className="mt-6">
        {store ? (
          <StoreManager
            storeName={store.profile?.storeName ?? ""}
            bio={store.profile?.bio ?? ""}
            contact={me.user.whatsappNumber ?? ""}
            branches={store.branches}
            locations={locations}
            activeListings={store.activeListings}
          />
        ) : (
          <div className="border border-rule bg-white p-6">
            <p className="text-[13.5px] text-taupe">{t("ar", "storePage.loadFailed")}</p>
          </div>
        )}
      </div>
    </div>
  );
}

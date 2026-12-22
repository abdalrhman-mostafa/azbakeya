import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BulkImport } from "@/components/BulkImport";
import { apiGetServer } from "@/lib/api-server";
import { pageTitle } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";

export const metadata: Metadata = {
  title: { absolute: "استيراد جدول — أزبكية" },
  description: "اعرض كتبًا كثيرة مرة واحدة من ملف CSV.",
  alternates: {
    canonical: "/ar/sell/bulk",
    languages: { ar: "/ar/sell/bulk", en: "/sell/bulk", "x-default": "/ar/sell/bulk" },
  },
  robots: { index: false, follow: false },
};

export default async function ArabicBulkPage() {
  const me = await apiGetServer<{
    user: { accountType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN" };
  }>("/api/auth/me");
  if (!me) redirect("/ar/login?next=/ar/sell/bulk");

  return (
    <div className="shell section pb-24">
      <div className="max-w-[860px]">
        <p className="t-label text-muted">{t("ar", "bulk.label")}</p>
        <h1 className={pageTitle}>{t("ar", "bulk.title")}</h1>
        <p className="t-prose mt-3 text-brown-2">{t("ar", "bulk.intro")}</p>
        <p className="t-meta mt-2 text-muted">
          {t("ar", "bulk.shelfLine")}{" "}
          <Link href="/sell/photo" className="underline hover:text-brown">
            {t("ar", "bulk.addFromPhoto")}
          </Link>
          .
        </p>
        <p className="t-meta mt-2 text-muted">
          {t("ar", "bulk.oneAtATime")}{" "}
          <Link href="/ar/sell" className="underline hover:text-brown">
            {t("ar", "bulk.useForm")}
          </Link>
          .
        </p>

        <div className="mt-8">
          <BulkImport sellerType={me.user.accountType} />
        </div>
      </div>
    </div>
  );
}

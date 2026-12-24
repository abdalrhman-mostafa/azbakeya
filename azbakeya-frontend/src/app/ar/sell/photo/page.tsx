import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ShelfPhotoImport } from "@/components/ShelfPhotoImport";
import { apiGetServer } from "@/lib/api-server";
import { liveGenres } from "@/lib/live";
import { liveLocations } from "@/lib/live-locations";
import { pageTitle } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";

export const metadata: Metadata = {
  title: { absolute: "أضف من صورة — أزبكية" },
  description: "صوّر رفًا من كتبك، وراجع الكتب التي قرأتها الصورة قبل عرضها.",
  alternates: {
    canonical: "/sell/photo",
    languages: { ar: "/sell/photo", en: "/en/sell/photo", "x-default": "/sell/photo" },
  },
  robots: { index: false, follow: false },
};

export default async function ArabicShelfPhotoPage() {
  const me = await apiGetServer<{
    user: { accountType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN" };
  }>("/api/auth/me");
  if (!me) redirect("/login?next=/sell/photo");

  const [genres, locations] = await Promise.all([liveGenres(), liveLocations()]);

  return (
    <div className="shell section pb-24">
      <div className="max-w-[960px]">
        <p className="t-label text-muted">{t("ar", "shelf.label")}</p>
        <h1 className={pageTitle}>{t("ar", "shelf.title")}</h1>
        <p className="t-prose mt-3 text-brown-2">{t("ar", "shelf.intro")}</p>
        {/* One line per way out, each with its own link: on a phone the two sentences in one
            paragraph wrapped into a narrow column with a link at the end of each. */}
        <div className="t-meta mt-2 space-y-1 text-muted">
          <p>
            {t("ar", "shelf.sheetLine")}{" "}
            <Link href="/sell/bulk" className="underline hover:text-brown">
              {t("ar", "shelf.importSheet")}
            </Link>
          </p>
          <p>
            {t("ar", "shelf.oneBook")}{" "}
            <Link href="/sell" className="underline hover:text-brown">
              {t("ar", "shelf.useForm")}
            </Link>
          </p>
        </div>

        <div className="mt-8">
          <ShelfPhotoImport genres={genres} locations={locations} />
        </div>
      </div>
    </div>
  );
}

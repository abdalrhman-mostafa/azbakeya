import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/AccountForms";
import { readParam } from "@/lib/browse";
import { pageTitle } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";

export const metadata: Metadata = {
  title: { absolute: "كلمة مرور جديدة — أزبكية" },
  description: "اختر كلمة مرور جديدة لحسابك.",
  alternates: {
    canonical: "/ar/reset-password",
    languages: { ar: "/ar/reset-password", en: "/reset-password", "x-default": "/ar/reset-password" },
  },
  robots: { index: false, follow: false },
};

export default async function ArabicResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const sp = await searchParams;
  const token = readParam(sp.token);

  return (
    <div className="shell section flex justify-center pb-24">
      <div className="w-full max-w-md">
        <h1 className={pageTitle}>{t("ar", "auth.resetTitle")}</h1>
        <p className="t-prose mt-3 text-brown-2">{t("ar", "auth.resetIntro")}</p>
        <div className="mt-6 border border-rule bg-cream-2 p-6">
          <ResetPasswordForm token={token ?? null} />
        </div>
      </div>
    </div>
  );
}

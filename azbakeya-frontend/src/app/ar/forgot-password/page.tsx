import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/AccountForms";
import { pageTitle } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";

export const metadata: Metadata = {
  title: { absolute: "استعادة كلمة المرور — أزبكية" },
  description: "اطلب رابطًا لاختيار كلمة مرور جديدة.",
  alternates: {
    canonical: "/ar/forgot-password",
    languages: { ar: "/ar/forgot-password", en: "/forgot-password", "x-default": "/ar/forgot-password" },
  },
  robots: { index: false, follow: false },
};

export default function ArabicForgotPasswordPage() {
  return (
    <div className="shell section flex justify-center pb-24">
      <div className="w-full max-w-md">
        <h1 className={pageTitle}>{t("ar", "auth.forgotTitle")}</h1>
        <p className="t-prose mt-3 text-brown-2">{t("ar", "auth.forgotIntro")}</p>
        <div className="mt-6 border border-rule bg-cream-2 p-6">
          <ForgotPasswordForm />
        </div>
      </div>
    </div>
  );
}

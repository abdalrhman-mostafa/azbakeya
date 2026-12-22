import type { Metadata } from "next";
import { VerifyEmailPanel } from "@/components/AccountForms";
import { readParam } from "@/lib/browse";
import { pageTitle } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";

export const metadata: Metadata = {
  title: { absolute: "تأكيد البريد — أزبكية" },
  description: "أكّد البريد على حسابك.",
  alternates: {
    canonical: "/ar/verify-email",
    languages: { ar: "/ar/verify-email", en: "/verify-email", "x-default": "/ar/verify-email" },
  },
  robots: { index: false, follow: false },
};

export default async function ArabicVerifyEmailPage({ searchParams }: PageProps<"/verify-email">) {
  const sp = await searchParams;
  const token = readParam(sp.token);

  return (
    <div className="shell section flex justify-center pb-24">
      <div className="w-full max-w-md">
        <h1 className={pageTitle}>{t("ar", "auth.verifyTitle")}</h1>
        <p className="t-prose mt-3 text-brown-2">{t("ar", "auth.verifyIntro")}</p>
        <div className="mt-6 border border-rule bg-cream-2 p-6">
          <VerifyEmailPanel token={token ?? null} />
        </div>
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ExchangesClient } from "@/components/ExchangesClient";
import { apiGetServer } from "@/lib/api-server";
import { liveProposals } from "@/lib/live";
import { toExchangeProposals } from "@/lib/live-exchange";
import { pageTitle } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";

export const metadata: Metadata = {
  title: { absolute: "تبادل الكتب — أزبكية" },
  description: "عروض التبادل التي أرسلتها والتي وصلتك.",
  alternates: {
    canonical: "/ar/exchanges",
    languages: { ar: "/ar/exchanges", en: "/exchanges", "x-default": "/ar/exchanges" },
  },
};

export default async function ArabicExchangesPage() {
  // Proposals belong to an account, so a guest is sent to the Arabic sign-in with this page as the
  // destination, the same way the other gated Arabic pages carry their own path.
  const me = await apiGetServer<{ user: { id: string } }>("/api/auth/me");
  if (!me) redirect("/ar/login?next=/ar/exchanges");

  // Which side of a proposal this account is on decides whether the row offers Accept and Reject or
  // Cancel, so the page needs the account's own id.
  const proposals = await toExchangeProposals(await liveProposals(), me.user.id);

  return (
    <div className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>{t("ar", "xch.title")}</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        {t("ar", "xch.intro")}
      </p>
      <div className="mt-6">
        <ExchangesClient seed={proposals} />
      </div>
    </div>
  );
}

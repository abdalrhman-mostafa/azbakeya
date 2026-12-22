import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CompleteRegistration } from "@/components/CompleteRegistration";
import { apiGetServer } from "@/lib/api-server";
import { liveLocations } from "@/lib/live-locations";
import { BookmarkIcon } from "@/components/icons";
import { readParam } from "@/lib/browse";
import { t } from "@/lib/i18n/dictionary";

export const metadata: Metadata = {
  title: { absolute: "أكمل حسابك — أزبكية" },
  description: "آخر بيانات حسابك في أزبكية: رقم هاتفك والمكان الذي تعرض منه.",
  alternates: {
    canonical: "/ar/register/complete",
    languages: {
      ar: "/ar/register/complete",
      en: "/register/complete",
      "x-default": "/ar/register/complete",
    },
  },
  robots: { index: false, follow: false },
};

interface SessionUser {
  fullName: string;
  email: string | null;
  phone: string | null;
  districtId: number | null;
  accountType: string;
  needsOnboarding?: boolean;
}

export default async function ArabicCompleteRegistrationPage({
  searchParams,
}: PageProps<"/register/complete">) {
  const sp = await searchParams;
  const returnTo = safeReturnTo(readParam(sp.returnTo));

  const me = await apiGetServer<{ user: SessionUser }>("/api/auth/me");
  if (!me?.user) redirect(`/login?next=${encodeURIComponent(returnTo)}`);
  if (!me.user.needsOnboarding) redirect(returnTo);

  const locations = await liveLocations();

  return (
    <div className="mx-auto max-w-lg px-4 py-14 sm:py-16">
      <div className="border border-rule bg-white p-7 sm:p-8">
        <span className="flex size-11 items-center justify-center rounded-none bg-lavender/14">
          <BookmarkIcon size={21} className="text-lavender" />
        </span>
        <h1 className="mt-4 text-[26px] font-bold tracking-[-0.02em] text-charcoal">
          {t("ar", "reg.completeTitle")}
        </h1>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-taupe">
          {t("ar", "reg.completeIntro")}
        </p>

        <div className="mt-6">
          <CompleteRegistration
            locations={locations}
            accountType={me.user.accountType}
            returnTo={returnTo}
          />
        </div>
      </div>
    </div>
  );
}

/** Only a path on this site is a legal place to land: never another host. */
function safeReturnTo(value: string | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/dashboard";
  if (value.includes("\\") || value.includes(":")) return "/dashboard";
  return value;
}

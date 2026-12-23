import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DashboardClient } from "@/components/DashboardClient";
import { VerifyEmailNotice } from "@/components/VerifyEmailNotice";
import { StoreIcon, SwapIcon, UserIcon } from "@/components/icons";
import { apiGetServer } from "@/lib/api-server";
import { liveMyListings, liveMyNumbers, liveProposals } from "@/lib/live";
import { cx, pageTitle, pill, pillBase, pillSize } from "@/lib/ui";

export const metadata: Metadata = {
  title: { absolute: "عروضي — أزبكية" },
  description: "كل كتاب عرضته وحالته الآن.",
  alternates: {
    canonical: "/ar/dashboard",
    languages: { ar: "/ar/dashboard", en: "/dashboard", "x-default": "/ar/dashboard" },
  },
};

export default async function ArabicDashboardPage() {
  const me = await apiGetServer<{
    user: { id: string; accountType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN" };
  }>("/api/auth/me");
  if (!me) redirect("/ar/login?next=/ar/dashboard");

  const isBookstore = me.user.accountType === "BOOKSTORE";

  const [listings, numbers] = await Promise.all([liveMyListings(), liveMyNumbers()]);
  const proposals = await liveProposals();
  const pendingExchanges = proposals.filter(
    (proposal) =>
      proposal.receiverId === me.user.id &&
      (proposal.status === "PENDING" || proposal.status === "COUNTERED"),
  ).length;

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={pageTitle}>عروضي</h1>
          <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
            كل كتاب عرضته وحالته الآن. العرض مجاني، ولا نأخذ عمولة. اسمك وبيانات التواصل في{" "}
            <Link href="/ar/profile" className="font-semibold text-brown underline">
              ملفك الشخصي
            </Link>
            .
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/ar/exchanges" className={cx(pillBase, pillSize.md, pill.oatmeal)}>
            <SwapIcon size={16} />
            تبادل الكتب
            {pendingExchanges > 0 && (
              <span className="ml-1 inline-flex min-w-5 items-center justify-center bg-accent px-1.5 text-[11px] font-semibold text-cream-2 tabular-nums">
                {pendingExchanges}
              </span>
            )}
          </Link>
          <Link href="/ar/profile" className={cx(pillBase, pillSize.md, pill.oatmeal)}>
            <UserIcon size={16} />
            ملفي الشخصي
          </Link>
          {isBookstore && (
            <Link href="/dashboard/store" className={cx(pillBase, pillSize.md, pill.oatmeal)}>
              <StoreIcon size={16} />
              ملف المكتبة
            </Link>
          )}
        </div>
      </div>

      <VerifyEmailNotice className="mt-8" />

      <div className="mt-8">
        <DashboardClient seed={listings} numbers={numbers} />
      </div>
    </div>
  );
}

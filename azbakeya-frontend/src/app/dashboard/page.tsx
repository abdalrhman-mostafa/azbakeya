import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DashboardClient } from "@/components/DashboardClient";
import { VerifyEmailNotice } from "@/components/VerifyEmailNotice";
import { StoreIcon, UserIcon } from "@/components/icons";
import { apiGetServer } from "@/lib/api-server";
import { liveMyListings } from "@/lib/live";
import { cx, pageTitle, pill, pillBase, pillSize } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Dashboard",
  description: "Manage your listings, statuses and seller profile.",
};

export default async function DashboardPage() {
  const me = await apiGetServer<{
    user: { id: string; accountType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN" };
  }>("/api/auth/me");
  if (!me) redirect("/login");

  // Only a bookstore account has a store to manage; an individual account that saw this link
  // landed on a page describing somebody else's shop.
  const isBookstore = me.user.accountType === "BOOKSTORE";

  const listings = await liveMyListings();

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={pageTitle}>My listings</h1>
          <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
            Every book you have listed and what it is doing. Listing stays free and
            Azbakeya takes no commission. Your name and contact details are on{" "}
            <Link href="/profile" className="font-semibold text-brown underline">
              My profile
            </Link>
            .
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/profile" className={cx(pillBase, pillSize.md, pill.oatmeal)}>
            <UserIcon size={16} />
            My profile
          </Link>
          {isBookstore && (
            <Link
              href="/dashboard/store"
              className={cx(pillBase, pillSize.md, pill.oatmeal)}
            >
              <StoreIcon size={16} />
              Bookstore profile
            </Link>
          )}
        </div>
      </div>

      <VerifyEmailNotice className="mt-8" />

      <div className="mt-8">
        <DashboardClient seed={listings} />
      </div>
    </div>
  );
}

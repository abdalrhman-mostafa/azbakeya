import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StoreManager } from "@/components/StoreManager";
import { StoreIcon } from "@/components/icons";
import { apiGetServer } from "@/lib/api-server";
import { liveLocations } from "@/lib/live-locations";
import { liveMyStore } from "@/lib/live-store";
import { cx, pageTitle, pill, pillBase, pillSize } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Bookstore profile",
  description: "Manage your store details and branches.",
};

interface StoreAccount {
  id: string;
  fullName: string;
  accountType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN";
  whatsappNumber: string | null;
}

export default async function StorePage() {
  const me = await apiGetServer<{ user: StoreAccount }>("/api/auth/me");
  if (!me) redirect("/login?next=/dashboard/store");

  // There is no upgrade path from an individual account to a bookstore one, so this page says
  // what the account is rather than showing a store manager that belongs to nobody.
  if (me.user.accountType !== "BOOKSTORE") {
    return (
      <div className="mx-auto max-w-[720px] px-4 py-10 sm:px-6">
        <h1 className={pageTitle}>Bookstore profile</h1>
        <div className="mt-6 border border-rule bg-white p-6 sm:p-8">
          <span className="flex size-12 items-center justify-center bg-oatmeal text-brown">
            <StoreIcon size={22} />
          </span>
          <h2 className="mt-3 font-display text-[20px] font-semibold text-brown">
            This page is for bookstore accounts
          </h2>
          <p className="mt-2 max-w-md text-[13.5px] leading-relaxed text-taupe">
            {me.user.fullName}, your account is an individual seller, so it has no store name,
            branches or store page. Everything about your account, including the WhatsApp number
            buyers reach you on, is on My profile.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/profile" className={cx(pillBase, pillSize.md, pill.accent)}>
              Go to My profile
            </Link>
            <Link href="/dashboard" className={cx(pillBase, pillSize.md, pill.oatmeal)}>
              Back to My listings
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
          <h1 className={pageTitle}>Bookstore profile</h1>
          <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
            Your store details and every branch buyers can visit. This is the same
            information shown on your public profile.
          </p>
        </div>
        <Link
          href={`/sellers/${me.user.id}`}
          className={cx(pillBase, pillSize.md, pill.oatmeal)}
        >
          View public store page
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
            listingCap={store.listingCap}
            activeListings={store.activeListings}
          />
        ) : (
          <div className="border border-rule bg-white p-6">
            <p className="text-[13.5px] text-taupe">
              Your store could not be loaded just now, so nothing is shown here rather than
              a form that would not save. Reload the page to try again.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

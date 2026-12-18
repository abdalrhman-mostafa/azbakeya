import type { Metadata } from "next";
import { StoreManager } from "@/components/StoreManager";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Bookstore profile",
  description: "Manage your store details and branches.",
};

export default function StorePage() {
  return (
    <div className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>Bookstore profile</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        Your store details and every branch buyers can visit. This is the same
        information shown on your public profile.
      </p>
      <div className="mt-6">
        <StoreManager storeId="s3" />
      </div>
    </div>
  );
}

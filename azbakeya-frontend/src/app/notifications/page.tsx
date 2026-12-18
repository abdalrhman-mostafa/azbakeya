import type { Metadata } from "next";
import { NotificationsClient } from "@/components/NotificationsClient";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Notifications",
  description: "Messages, exchange proposals and listing updates.",
};

export default function NotificationsPage() {
  return (
    <div className="mx-auto max-w-[820px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>Notifications</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        New messages, exchange proposals and anything that changes on your
        listings.
      </p>
      <div className="mt-6">
        <NotificationsClient />
      </div>
    </div>
  );
}

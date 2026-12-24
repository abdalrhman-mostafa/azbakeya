import type { Metadata } from "next";
import Link from "next/link";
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

      {/* The bell on a phone comes straight here, so the guide has to be reachable from this page
          too and not only from the menu a desk shows. */}
      <p className="mt-8 border-t border-rule pt-4 text-[12.5px] leading-relaxed text-taupe">
        New to Azbakeya?{" "}
        <Link href="/en/guide" className="font-semibold text-brown underline">
          How to use the site
        </Link>
        .
      </p>
    </div>
  );
}

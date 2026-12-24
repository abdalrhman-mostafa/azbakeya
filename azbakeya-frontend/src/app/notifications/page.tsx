import type { Metadata } from "next";
import Link from "next/link";
import { NotificationsClient } from "@/components/NotificationsClient";
import { PushOptIn } from "@/components/PushOptIn";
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
        {/* The VAPID public key is read from the environment when this page is rendered, not baked
            into the bundle at build time: the same image can be deployed against another key pair
            without a rebuild. It is public by design; the private half never leaves the API. */}
        <PushOptIn vapidPublicKey={process.env.VAPID_PUBLIC_KEY ?? null} />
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

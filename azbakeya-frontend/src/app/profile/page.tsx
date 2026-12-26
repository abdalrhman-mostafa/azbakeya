import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { NotificationPreferences } from "@/components/NotificationPreferences";
import { ProfileForm, type ProfileUser } from "@/components/ProfileForm";
import { apiGetServer } from "@/lib/api-server";
import { liveLocations } from "@/lib/live-locations";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "My Profile",
  description: "Your name, contact details and location on Azbakeya.",
};

export default async function ProfilePage() {
  const me = await apiGetServer<{ user: ProfileUser }>("/api/auth/me");
  if (!me) redirect("/en/login?next=/en/profile");

  const locations = await liveLocations();

  return (
    <div className="mx-auto max-w-[860px] px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={pageTitle}>My profile</h1>
          <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
            Your account details and how buyers reach you. Your books live on{" "}
            <Link href="/en/dashboard" className="font-semibold text-brown underline">
              My Listings
            </Link>
            .
          </p>
        </div>
      </div>

      <ProfileForm user={me.user} locations={locations} />

      {/* What reaches this person, next to the details of the account it reaches. */}
      {/* Whether the site can put a notification on a device at all is a fact about this host's
          environment, so it is read here and the switch is only offered when it is true. */}
      <NotificationPreferences pushAvailable={Boolean(process.env.VAPID_PUBLIC_KEY?.trim())} />
    </div>
  );
}

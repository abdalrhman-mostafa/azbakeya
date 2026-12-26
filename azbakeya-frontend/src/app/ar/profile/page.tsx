import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NotificationPreferences } from "@/components/NotificationPreferences";
import { ProfileForm, type ProfileUser } from "@/components/ProfileForm";
import { apiGetServer } from "@/lib/api-server";
import { liveLocations } from "@/lib/live-locations";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: { absolute: "ملفي الشخصي — أزبكية" },
  description: "بيانات حسابك، وكيف يصل إليك المشترون.",
  alternates: {
    canonical: "/profile",
    languages: { ar: "/profile", en: "/en/profile", "x-default": "/profile" },
  },
};

export default async function ArabicProfilePage() {
  const me = await apiGetServer<{ user: ProfileUser }>("/api/auth/me");
  if (!me) redirect("/login?next=/profile");

  const locations = await liveLocations();

  return (
    <div className="mx-auto max-w-[860px] px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={pageTitle}>ملفي الشخصي</h1>
          <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
            بيانات حسابك، وكيف يصل إليك المشترون، وكل ما نشرته من عروض.
          </p>
        </div>
      </div>

      <ProfileForm user={me.user} locations={locations} />

      {/* What reaches this person, next to the details of the account it reaches. */}
      {/* Same rule as the English page: no key on this host, no switch to offer. */}
      <NotificationPreferences pushAvailable={Boolean(process.env.VAPID_PUBLIC_KEY?.trim())} />
    </div>
  );
}

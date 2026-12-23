import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ProfileForm, type ProfileUser } from "@/components/ProfileForm";
import { apiGetServer } from "@/lib/api-server";
import { liveLocations } from "@/lib/live-locations";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: { absolute: "ملفي الشخصي — أزبكية" },
  description: "بيانات حسابك، وكيف يصل إليك المشترون.",
  alternates: {
    canonical: "/ar/profile",
    languages: { ar: "/ar/profile", en: "/profile", "x-default": "/ar/profile" },
  },
};

export default async function ArabicProfilePage() {
  const me = await apiGetServer<{ user: ProfileUser }>("/api/auth/me");
  if (!me) redirect("/ar/login?next=/ar/profile");

  const locations = await liveLocations();

  return (
    <div className="mx-auto max-w-[860px] px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={pageTitle}>ملفي الشخصي</h1>
          <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
            بيانات حسابك، وكيف يصل إليك المشترون. كتبك في{" "}
            <Link href="/ar/dashboard" className="font-semibold text-brown underline">
              عروضي
            </Link>
            .
          </p>
        </div>
      </div>

      <ProfileForm user={me.user} locations={locations} />
    </div>
  );
}

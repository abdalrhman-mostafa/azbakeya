import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminConsole } from "@/components/AdminConsole";
import { AdminRefusal } from "@/components/AdminClient";
import { apiGetServer } from "@/lib/api-server";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Moderation",
  description: "The site at a glance, the people on it, and the reports filed against listings.",
  robots: { index: false, follow: false },
};

type Session = { user: { accountType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN" } };

type Stats = {
  users: number; listings: number; activeListings: number; hiddenListings: number;
  soldListings: number; draftListings: number; expiredListings: number; deletedListings: number;
  conversations: number; messages: number; openReports: number;
  newUsers7d: number; newListings7d: number; newMessages7d: number; newReports7d: number;
};

export default async function AdminPage() {
  const me = await apiGetServer<Session>("/api/auth/me");
  if (!me) redirect("/en/login?next=/admin");

  // The role is the account's own, read from the API on this request. Nothing about the site is
  // fetched, rendered or serialized unless this is an admin session.
  const isAdmin = me.user.accountType === "ADMIN";
  const stats = isAdmin ? await apiGetServer<Stats>("/api/moderation/admin/stats") : null;

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>Moderation</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        What the site holds, who is on it, and what has been reported. Deleting a listing or an
        account takes it off the site for everyone; the record stays in the database so a mistake can
        be traced and undone there.
      </p>
      <div className="mt-6">
        {stats ? <AdminConsole initialStats={stats} /> : <AdminRefusal />}
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  AdminClient,
  AdminRefusal,
  type AdminReport,
} from "@/components/AdminClient";
import { apiGetServer } from "@/lib/api-server";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Moderation",
  description: "Reported listings and moderation actions.",
};

type Session = { user: { accountType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN" } };

export default async function AdminPage() {
  const me = await apiGetServer<Session>("/api/auth/me");
  if (!me) redirect("/login?next=/admin");

  // The role is the account's own, read from the API on this request. Nothing about
  // the reports is fetched, rendered or serialized unless this is an admin session.
  const isAdmin = me.user.accountType === "ADMIN";
  const reports = isAdmin
    ? ((await apiGetServer<{ items: AdminReport[] }>(
        "/api/moderation/admin/reports?status=ALL",
      ))?.items ?? [])
    : null;

  return (
    <div className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>Moderation</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        Reports filed by buyers and sellers, with the listing they point at.
        Hiding a listing keeps it out of Browse without deleting it.
      </p>
      <div className="mt-6">
        {reports ? <AdminClient initial={reports} /> : <AdminRefusal />}
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import { AdminClient } from "@/components/AdminClient";
import { REPORTS } from "@/data/reports";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Moderation",
  description: "Reported listings and moderation actions.",
};

export default function AdminPage() {
  return (
    <div className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>Moderation</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        Reports filed by buyers and sellers, with the listing they point at.
        Hiding a listing keeps it out of Browse without deleting it.
      </p>
      <div className="mt-6">
        <AdminClient seed={REPORTS} />
      </div>
    </div>
  );
}

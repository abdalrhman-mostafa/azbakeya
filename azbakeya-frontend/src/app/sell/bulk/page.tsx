import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BulkImport } from "@/components/BulkImport";
import { apiGetServer } from "@/lib/api-server";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Import a Sheet",
  description: "List many books at once from a CSV sheet.",
};

export default async function BulkImportPage() {
  const me = await apiGetServer<{
    user: { accountType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN" };
  }>("/api/auth/me");

  if (!me) redirect("/login");
  if (me.user.accountType === "ADMIN") redirect("/dashboard");

  return (
    <div className="shell section pb-24">
      <div className="max-w-[860px]">
        <p className="t-label text-muted">Bulk</p>
        <h1 className={pageTitle}>Import a sheet</h1>
        <p className="t-prose mt-3 text-brown-2">
          Fill in the template, check it, then import the whole sheet at once. Every row is checked
          against the same rules as the single-listing form, and you see exactly which rows will
          fail before anything is created.
        </p>
        <p className="t-meta mt-2 text-muted">
          Have a shelf instead of a sheet?{" "}
          <Link href="/sell/photo" className="underline hover:text-brown">
            Add from a photo
          </Link>
          .
        </p>
        <p className="t-meta mt-2 text-muted">
          Listing one book at a time?{" "}
          <Link href="/sell" className="underline hover:text-brown">
            Use the form
          </Link>
          .
        </p>

        <div className="mt-8">
          <BulkImport sellerType={me.user.accountType} />
        </div>
      </div>
    </div>
  );
}

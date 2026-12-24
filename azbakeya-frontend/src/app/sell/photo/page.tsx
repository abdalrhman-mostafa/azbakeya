import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ShelfPhotoImport } from "@/components/ShelfPhotoImport";
import { apiGetServer } from "@/lib/api-server";
import { liveGenres } from "@/lib/live";
import { liveLocations } from "@/lib/live-locations";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Add from a Photo",
  description: "Photograph a shelf and turn the books on it into listings, one review at a time.",
};

export default async function ShelfPhotoPage() {
  const me = await apiGetServer<{
    user: { accountType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN" };
  }>("/api/auth/me");

  if (!me) redirect("/en/login?next=/en/sell/photo");

  const [genres, locations] = await Promise.all([liveGenres(), liveLocations()]);

  return (
    <div className="shell section pb-24">
      <div className="max-w-[960px]">
        <p className="t-label text-muted">Bulk</p>
        <h1 className={pageTitle}>Add from a photo</h1>
        <p className="t-prose mt-3 text-brown-2">
          Photograph a shelf or a pile, and the books it can read come back as a table you check
          before anything is listed. Nothing is created from a photo: you edit the rows, set the
          condition and price, and import the batch the same way a sheet is imported.
        </p>
        {/* One line per way out, each with its own link: on a phone the two sentences in one
            paragraph wrapped into a narrow column with a link at the end of each. */}
        <div className="t-meta mt-2 space-y-1 text-muted">
          <p>
            Have the details in a spreadsheet?{" "}
            <Link href="/en/sell/bulk" className="underline hover:text-brown">
              Import a sheet
            </Link>
          </p>
          <p>
            Listing one book?{" "}
            <Link href="/en/sell" className="underline hover:text-brown">
              Use the form
            </Link>
          </p>
        </div>

        <div className="mt-8">
          <ShelfPhotoImport genres={genres} locations={locations} />
        </div>
      </div>
    </div>
  );
}

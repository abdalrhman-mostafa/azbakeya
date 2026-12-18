import type { Metadata } from "next";
import Link from "next/link";
import { SellForm } from "@/components/SellForm";
import { VerifyEmailNotice } from "@/components/VerifyEmailNotice";
import { apiGetServer } from "@/lib/api-server";
import { liveGenres } from "@/lib/live";
import { liveLocations } from "@/lib/live-locations";
import { readParam } from "@/lib/browse";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Sell a Book",
  description:
    "List a second-hand book for free. You set the price and buyers contact you directly.",
};

export default async function SellPage({ searchParams }: PageProps<"/sell">) {
  const sp = await searchParams;
  const editingId = readParam(sp.id);

  const [locations, genres, me] = await Promise.all([
    liveLocations(),
    liveGenres(),
    apiGetServer<{
      user: { whatsappNumber: string | null; facebookUrl: string | null };
    }>("/api/auth/me"),
  ]);

  return (
    <div className="mx-auto max-w-[860px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>{editingId ? "Edit listing" : "Sell a Book"}</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        Five fields and a price. Listing is free, there is no commission, and the
        number you type is the number buyers see.
      </p>
      <p className="t-meta mt-2 text-muted">
        Many books at once?{" "}
        <Link href="/sell/bulk" className="underline hover:text-brown">
          Import a sheet
        </Link>
        .
      </p>
      <VerifyEmailNotice className="mt-6" />

      <div className="mt-6">
        <SellForm
          editingId={editingId}
          locations={locations}
          genres={genres}
          contact={{
            whatsapp: me?.user.whatsappNumber ?? null,
            facebook: me?.user.facebookUrl ?? null,
          }}
        />
      </div>
    </div>
  );
}

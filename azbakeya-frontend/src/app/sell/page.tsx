import type { Metadata } from "next";
import { SellForm } from "@/components/SellForm";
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
  const locations = await liveLocations();

  return (
    <div className="mx-auto max-w-[860px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>{editingId ? "Edit listing" : "Sell a Book"}</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        Five fields and a price. Listing is free, there is no commission, and the
        number you type is the number buyers see.
      </p>
      <div className="mt-6">
        <SellForm editingId={editingId} locations={locations} />
      </div>
    </div>
  );
}

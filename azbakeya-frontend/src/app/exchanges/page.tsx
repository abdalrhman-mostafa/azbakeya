import type { Metadata } from "next";
import { ExchangesClient } from "@/components/ExchangesClient";
import { liveProposals } from "@/lib/live";
import { toExchangeProposals } from "@/lib/live-exchange";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Book Exchanges",
  description: "Proposals you sent and received for swapping books.",
};

export default async function ExchangesPage() {
  const proposals = await toExchangeProposals(await liveProposals());

  return (
    <div className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>Book exchanges</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        Swap a copy you have finished for one you want. A cash difference is
        optional and agreed between the two of you.
      </p>
      <div className="mt-6">
        <ExchangesClient seed={proposals} />
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ExchangesClient } from "@/components/ExchangesClient";
import { apiGetServer } from "@/lib/api-server";
import { liveProposals } from "@/lib/live";
import { toExchangeProposals } from "@/lib/live-exchange";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Book Exchanges",
  description: "Proposals you sent and received for swapping books.",
};

export default async function ExchangesPage() {
  // Proposals belong to an account, so a guest is sent to sign in rather than shown an empty
  // list that looks like their own.
  const me = await apiGetServer<{ user: { id: string } }>("/api/auth/me");
  if (!me) redirect("/en/login?next=/en/exchanges");
  // Which side of a proposal this account is on decides whether the row offers Accept and Reject or
  // Cancel. Without the id the page treated every proposal as one this account had sent, so a buyer's
  // offer reached the seller as "To a seller" with only a Cancel button and could never be answered.
  const proposals = await toExchangeProposals(await liveProposals(), me.user.id);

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

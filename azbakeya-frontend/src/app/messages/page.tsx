import type { Metadata } from "next";
import { MessagesClient } from "@/components/MessagesClient";
import { cookies } from "next/headers";
import { liveConversationsFor } from "@/lib/live-chat";
import { liveMe, liveListingsByIds } from "@/lib/live";
import { readParam } from "@/lib/browse";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Messages",
  description: "Talk to buyers and sellers about a listing.",
};

export default async function MessagesPage({ searchParams }: PageProps<"/messages">) {
  const sp = await searchParams;
  const me = await liveMe();
  const threads = me ? await liveConversationsFor((await cookies()).toString(), me.id) : [];
  const books = await liveListingsByIds(threads.map((thread) => thread.listingId));

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>Messages</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        Agree the price and the handover here, or move to WhatsApp whenever it is
        easier.
      </p>
      <div className="mt-6">
        <MessagesClient
          seed={threads}
          books={books}
          openConversationId={readParam(sp.c)}
        />
      </div>
    </div>
  );
}

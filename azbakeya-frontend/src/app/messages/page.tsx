import type { Metadata } from "next";
import { MessagesClient } from "@/components/MessagesClient";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { liveConversationsFor } from "@/lib/live-chat";
import { liveMe, liveListingsByIds } from "@/lib/live";
import { readParam } from "@/lib/browse";
import { contactMessage } from "@/lib/contact";
import { pageTitle } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";

export const metadata: Metadata = {
  title: "Messages",
  description: "Talk to buyers and sellers about a listing.",
};

export default async function MessagesPage({ searchParams }: PageProps<"/messages">) {
  const sp = await searchParams;
  const me = await liveMe();
  // An empty inbox is not what a signed-out visitor has: they have no account yet. Same answer
  // as the dashboard and the profile, so every signed-in page asks the same way.
  if (!me) redirect("/en/login?next=/en/messages");
  const threads = await liveConversationsFor((await cookies()).toString(), me.id, t("en", "msg.userFallback"));
  // A direct thread has no listing, so only the ones that have one are asked for.
  const books = await liveListingsByIds(threads.flatMap((thread) => (thread.listingId ? [thread.listingId] : [])));
  const conversationId = readParam(sp.c);
  const selected = threads.find((thread) => thread.id === conversationId);
  const listing = books.find((book) => book.id === selected?.listingId);
  const initialDraft = readParam(sp.compose) === "1" && selected?.messages.length === 0 && listing
    ? contactMessage(selected.buyerName, listing.title, listing.priceAsEntered || null)
    : "";

  return (
    <div className="mx-auto max-w-[1100px] overflow-x-clip px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>Messages</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        {t("en", "msg.intro")}
      </p>
      <div className="mt-6">
        <MessagesClient
          seed={threads}
          books={books}
          key={JSON.stringify([conversationId, readParam(sp.compose)])}
          openConversationId={conversationId}
          initialDraft={initialDraft}
          meId={me?.id ?? ""}
        />
      </div>
    </div>
  );
}

import { API_ORIGIN } from "@/lib/api";
import type { Conversation, Message } from "@/data/types";

interface ApiConversation {
  id: string;
  listingId: string | null;
  listingTitle: string | null;
  counterpartId: string;
  counterpartName: string | null;
  unread: number;
  lastMessageAt: string;
}

interface ApiMessage {
  id: string;
  senderId: string;
  body: string | null;
  createdAt: string;
  books?: { id: string; title: string; price: string | null; url: string }[] | null;
}

/**
 * Server-side: the signed-in user's conversations, each with its most recent messages.
 *
 * `unnamed` is what a thread calls a person whose account has no name yet: it is the page's own
 * words, because the fallback lands in the page's language, not the API's.
 */
export async function liveConversationsFor(
  cookieHeader: string,
  meId: string,
  unnamed = "Azbakeya reader",
): Promise<Conversation[]> {
  let conversations: ApiConversation[] = [];
  try {
    const response = await fetch(`${API_ORIGIN}/api/chat/conversations`, {
      headers: { cookie: cookieHeader, Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) return [];
    conversations = ((await response.json()) as { items: ApiConversation[] }).items;
  } catch {
    return [];
  }

  return Promise.all(
    conversations.map(async (conversation) => {
      // Messages belong to the signed-in user, so this call carries their cookies too.
      let messages: { items: ApiMessage[] } | null = null;
      try {
        const response = await fetch(
          `${API_ORIGIN}/api/chat/conversations/${conversation.id}/messages?limit=50`,
          { headers: { cookie: cookieHeader, Accept: "application/json" }, cache: "no-store" },
        );
        if (response.ok) messages = (await response.json()) as { items: ApiMessage[] };
      } catch {
        messages = null;
      }

      return {
        id: conversation.id,
        listingId: conversation.listingId,
        sellerId: "",
        counterpartId: conversation.counterpartId,
        buyerName: conversation.counterpartName ?? unnamed,
        unread: conversation.unread,
        messages: (messages?.items ?? []).map<Message>((message) => ({
          id: message.id,
          from: message.senderId === meId ? "me" : "them",
          body: message.body ?? "",
          at: message.createdAt,
          books: message.books ?? null,
        })),
      };
    }),
  );
}

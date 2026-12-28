"use client";

import Link from "next/link";
import { useLocale } from "@/lib/i18n/use-locale";
import { t } from "@/lib/i18n/dictionary";
import { useEffect, useState } from "react";
import { FacebookMark, InstagramMark, WhatsAppMark } from "@/components/brand-icons";
import { useSession } from "@/components/session";
import { apiGet, apiMutate } from "@/lib/api";
import { useRouter } from "next/navigation";
import { facebookHref, instagramHref, tiktokHref, websiteHref, whatsAppHref } from "@/lib/contact";
import { track } from "@/lib/analytics";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";
import { hrefFor } from "@/lib/i18n/locales";

/**
 * A seller's contact details, for a signed-in visitor only.
 *
 * Nothing here is server-rendered: the public profile carries the shop, the place and the stock,
 * and the number comes from GET /api/contact/sellers/{id}, which refuses a request without a
 * session. Signed out, the control is a way to sign in that comes back to this page.
 */
type Contact = {
  whatsappNumber: string | null;
  facebookUrl: string | null;
  instagramHandle: string | null;
  /** The seller's own site and TikTok: the account's links, not the listing's. */
  websiteUrl?: string | null;
  tiktokUrl?: string | null;
  branches: { id: string; phone: string | null }[];
};

function useSellerContact(sellerId: string) {
  const { user, hydrated } = useSession();
  const [fetched, setFetched] = useState<{ sellerId: string; contact: Contact } | null>(null);
  const [loaded, setLoaded] = useState(false);
  // A request that fails is an answer too. Without this the control sat on "Loading contact
  // details…" for as long as the page was open, which reads as a site that never finishes loading.
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!hydrated || !user) return;
    let live = true;
    apiGet<Contact>(`/api/contact/sellers/${sellerId}`)
      .then((value) => {
        if (!live) return;
        if (value) setFetched({ sellerId, contact: value });
        else setFailed(true);
      })
      .catch(() => {
        if (live) setFailed(true);
      })
      .finally(() => {
        if (live) setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, [hydrated, user, sellerId, attempt]);

  // Derived, not stored: a signed-out visitor never sees a contact, whatever was fetched
  // before they signed out, and a different seller never inherits the previous answer.
  const signedIn = Boolean(user) && hydrated;
  const contact =
    signedIn && fetched && fetched.sellerId === sellerId ? fetched.contact : null;

  return {
    signedIn,
    hydrated,
    contact,
    loaded: signedIn && loaded,
    failed: signedIn && failed,
    retry: () => {
      setFailed(false);
      setLoaded(false);
      setAttempt((value) => value + 1);
    },
  };
}

export function SellerContact({
  sellerId,
  sellerName,
  path,
}: {
  sellerId: string;
  sellerName: string;
  path: string;
}) {
  const locale = useLocale();
  const { signedIn, contact, loaded, failed, retry } = useSellerContact(sellerId);

  // Signed out is also the server's answer, so the way to sign in is in the HTML a visitor gets
  // without JavaScript. A signed-in visitor's client swaps it for the real buttons.
  if (!signedIn) {
    return (
      <Link
        href={hrefFor(locale, `/login?next=${encodeURIComponent(path)}`)}
        className={cx(pillBase, pillSize.md, pill.accent)}
      >
        <WhatsAppMark size={16} />{t(locale, "contact.signIn")}</Link>
    );
  }

  const waHref = contact ? whatsAppHref(contact.whatsappNumber) : null;
  const fbHref = contact ? facebookHref(contact.facebookUrl) : null;
  const igHref = contact ? instagramHref(contact.instagramHandle) : null;
  const siteHref = contact ? websiteHref(contact.websiteUrl) : null;
  const ttHref = contact ? tiktokHref(contact.tiktokUrl) : null;

  if (!contact && failed) {
    return (
      <p className="t-meta max-w-[260px] text-muted">
        {t(locale, "contact.failedLead")}{" "}
        <button type="button" onClick={retry} className="font-semibold text-brown underline">{t(locale, "contact.tryAgain")}</button>
      </p>
    );
  }

  if (!contact) {
    return (
      <p className="t-meta max-w-[260px] text-muted" aria-live="polite">
        {loaded ? t(locale, "contact.unavailable") : t(locale, "contact.loading")}
      </p>
    );
  }

  if (!waHref && !fbHref && !igHref && !siteHref && !ttHref) {
    // No phone number, no Facebook page and no Instagram is not the same as unreachable: a seller with neither still
    // has a thread here, so the profile offers Message instead of telling the reader to go and open a
    // listing first. The name sits inside the sentence, and it can be in the other script from the one
    // the reader is in, so it is isolated and the sentence's own direction places the full stop.
    const [before, after] = t(locale, "contact.noChannel").split("{name}");
    return (
      <div className="w-full max-w-md">
        <p className="t-meta text-muted">
          {before}
          <bdi>{sellerName}</bdi>
          {after}
        </p>
        <div className="mt-3 flex w-full flex-col gap-2 sm:flex-row sm:items-stretch">
          <MessageSeller sellerId={sellerId} />
        </div>
      </div>
    );
  }

  // One structure in both languages. The labels are different widths - "WHATSAPP" beside "واتساب" -
  // so a plain wrapping row fitted three buttons in Arabic and two plus a stray in English. Here the
  // row is explicit: stacked and full width on a phone, three equal peers from sm up, with WhatsApp
  // still the filled one because it is the action this shop chose to offer first.
  return (
    <div className="flex w-full max-w-md flex-col gap-2 sm:flex-row sm:items-stretch">
      {waHref && (
        <a
          href={waHref}
          onClick={() => track("contact_seller_click", { channel: "whatsapp", seller_id: sellerId })}
          target="_blank"
          rel="noreferrer noopener"
          className={cx(pillBase, pillSize.md, pill.accent, "w-full justify-center sm:w-auto sm:flex-1")}
        >
          <WhatsAppMark size={16} />
          WhatsApp
        </a>
      )}
      {fbHref && (
        <a
          href={fbHref}
          onClick={() => track("contact_seller_click", { channel: "facebook", seller_id: sellerId })}
          target="_blank"
          rel="noreferrer noopener"
          className={cx(pillBase, pillSize.md, pill.outline, "w-full justify-center sm:w-auto sm:flex-1")}
        >
          <FacebookMark size={16} />
          Facebook
        </a>
      )}
      {igHref && (
        <a
          href={igHref}
          onClick={() => track("contact_seller_click", { channel: "instagram", seller_id: sellerId })}
          target="_blank"
          rel="noreferrer noopener"
          className={cx(pillBase, pillSize.md, pill.outline, "w-full justify-center sm:w-auto sm:flex-1")}
        >
          <InstagramMark size={16} />
          Instagram
        </a>
      )}
      {siteHref && (
        <a
          href={siteHref}
          onClick={() => track("contact_seller_click", { channel: "website", seller_id: sellerId })}
          target="_blank"
          rel="noreferrer noopener"
          className={cx(pillBase, pillSize.md, pill.outline, "w-full justify-center sm:w-auto sm:flex-1")}
        >
          {t(locale, "contact.website")}
        </a>
      )}
      {ttHref && (
        <a
          href={ttHref}
          onClick={() => track("contact_seller_click", { channel: "tiktok", seller_id: sellerId })}
          target="_blank"
          rel="noreferrer noopener"
          className={cx(pillBase, pillSize.md, pill.outline, "w-full justify-center sm:w-auto sm:flex-1")}
        >
          {t(locale, "contact.tiktok")}
        </a>
      )}
      <MessageSeller sellerId={sellerId} />
    </div>
  );
}

/**
 * A message inside the site, beside the phone number and never instead of it.
 *
 * It opens the direct thread between this reader and this seller, creating it the first time: the
 * same conversation the inbox lists, with no book behind it. The API decides whether that is allowed
 * (a verified address, no block, not yourself), so a refusal comes back as a sentence here rather
 * than as a button that silently does nothing.
 */
function MessageSeller({ sellerId }: { sellerId: string }) {
  const locale = useLocale();
  const router = useRouter();
  const [state, setState] = useState<"idle" | "opening" | "failed">("idle");

  const open = async () => {
    if (state === "opening") return;
    setState("opening");
    try {
      const answer = await apiMutate<{ conversationId: string }>("/api/chat/conversations/direct", "POST", {
        userId: sellerId,
      });
      router.push(hrefFor(locale, `/messages?c=${answer.conversationId}`));
    } catch {
      setState("failed");
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void open()}
        disabled={state === "opening"}
        className={cx(
          pillBase,
          pillSize.md,
          pill.outline,
          "w-full justify-center sm:w-auto sm:flex-1",
          state === "opening" && "opacity-60",
        )}
      >
        {state === "opening" ? t(locale, "contact.openingMessage") : t(locale, "contact.message")}
      </button>
      {state === "failed" && (
        <span className="text-[12px] text-coral" role="status">
          {t(locale, "contact.messageFailed")}
        </span>
      )}
    </>
  );
}

/**
 * The branch list. A phone number is contact, so it only appears for a signed-in visitor; the
 * branch's place and hours are public and stay server-rendered.
 */
export function SellerBranches({
  sellerId,
  branches,
}: {
  sellerId: string;
  branches: {
    id: string;
    name: string;
    street: string;
    district: string;
    hours: string;
    /** The shop's own note on how to reach this branch, empty when it has not written one. */
    directions?: string;
  }[];
}) {
  const locale = useLocale();
  const { signedIn, contact } = useSellerContact(sellerId);
  const phoneOf = (branchId: string) =>
    signedIn ? contact?.branches.find((branch) => branch.id === branchId)?.phone ?? null : null;

  return (
    <ul className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
      {branches.map((branch) => {
        const phone = phoneOf(branch.id);
        return (
          <li key={branch.id} className="rounded-none bg-oatmeal p-4">
            <p className="text-[13.5px] font-semibold text-charcoal">
              {branch.name || t(locale, "store.mainBranch")}
            </p>
            <p className="mt-1 text-[12.5px] text-taupe">
              {branch.street}, {branch.district}
            </p>
            <p className="mt-1 text-[12px] text-taupe">{branch.hours}</p>
            {branch.directions && (
              <p dir="auto" className="mt-1.5 border-s border-rule ps-2.5 text-[12px] leading-[1.8] text-taupe">
                {branch.directions}
              </p>
            )}
            {phone && (
              <p className="mt-1 text-[12px] text-taupe tabular-nums">{phone}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

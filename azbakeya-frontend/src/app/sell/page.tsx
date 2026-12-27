import type { Metadata } from "next";
import { languageAlternates } from "@/lib/seo";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SellSitting } from "@/components/SellSitting";
import { VerifyEmailNotice } from "@/components/VerifyEmailNotice";
import { apiGetServer } from "@/lib/api-server";
import { liveGenres, liveListing } from "@/lib/live";
import { liveLocations } from "@/lib/live-locations";
import { readParam } from "@/lib/browse";
import { pageTitle, pill, pillBase, pillSize, cx } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Sell a second-hand book",
  description:
    "List a second-hand book for free. You set the price, the listing stays yours, and buyers contact you directly.",
  alternates: {
    canonical: "/en/sell",
    languages: languageAlternates("/sell"),
  },
};

export default async function SellPage({ searchParams }: PageProps<"/sell">) {
  const sp = await searchParams;
  const editingId = readParam(sp.id);

  const [locations, genres, me] = await Promise.all([
    liveLocations(),
    liveGenres(),
    apiGetServer<{
      user: {
        id: string;
        whatsappNumber: string | null;
        facebookUrl: string | null;
        districtId: number | null;
      };
    }>("/api/auth/me"),
  ]);

  // Selling needs an account: without one the form can be filled and then refuses at publish, which
  // is a dead end. Send the visitor to sign in first, as the dashboard and the profile already do.
  if (!me) redirect("/en/login?next=/en/sell");

  // ?id= is the edit page. The listing is loaded here, on the server, and only the seller may edit
  // it: a form that posted a new listing instead would leave the seller with two copies of the
  // same book, and one that loaded somebody else's listing would show their details to edit.
  // Loaded as the viewer, not as the public: a draft is not on the site, so the public read
  // answers 404 for it and the seller could not reopen the book the queue just added. The
  // API still refuses anyone who is not its seller, and the check below refuses them again.
  const editing = editingId ? await liveListing(editingId, true) : null;
  const refused = Boolean(editingId) && (!editing || editing.sellerId !== me?.user.id);

  // How many books this seller has published right now, beside the queue. A count, not a ceiling:
  // there is no cap on publishing, so it is information the seller can read and nothing blocks on.
  const mine = await apiGetServer<{ items: { status?: string }[] }>("/api/listings/mine?pageSize=100");
  const liveCount = (mine?.items ?? []).filter((item) => item.status === "ACTIVE").length;

  return (
    <div className="mx-auto max-w-[860px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>{editing ? "Edit listing" : "Sell a Book"}</h1>

      {refused ? (
        <div className="mt-6 border border-rule-2 bg-white p-6">
          <h2 className="text-[17px] font-bold text-charcoal">
            {editing ? "This listing belongs to another seller" : "That listing is not here"}
          </h2>
          <p className="mt-2 max-w-md text-[13.5px] leading-relaxed text-taupe">
            {editing
              ? "You can only edit a listing you created. Nothing was changed."
              : "The listing may have been removed, or the link is wrong. Nothing was changed."}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/en/dashboard" className={cx(pillBase, pillSize.md, pill.lavender)}>
              My listings
            </Link>
            <Link href="/en/sell" className={cx(pillBase, pillSize.md, pill.oatmeal)}>
              Sell a book
            </Link>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
            {editing
              ? "Change anything here and save. The photos already on the listing are shown below, and a new photo is uploaded when you save."
              : "Five fields and a price. Listing is free, there is no commission, and the number you type is the number buyers see."}
          </p>
          <p className="t-meta mt-2 text-muted">
            Many books at once?{" "}
            <Link href="/en/sell/bulk" className="underline hover:text-brown">
              Import a sheet
            </Link>
            .
          </p>
          <VerifyEmailNotice className="mt-6" />

          <div className="mt-6">
            <SellSitting
              initial={editing ?? undefined}
              liveCount={liveCount}
              locations={locations}
              genres={genres}
              contact={{
                whatsapp: me?.user.whatsappNumber ?? null,
                facebook: me?.user.facebookUrl ?? null,
              }}
              homeDistrictId={me?.user.districtId ?? null}
            />
          </div>
        </>
      )}
    </div>
  );
}

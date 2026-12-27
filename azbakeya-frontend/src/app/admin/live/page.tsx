import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LiveTraffic } from "@/components/LiveTraffic";
import { apiGetServer } from "@/lib/api-server";

export const metadata: Metadata = {
  title: "Live traffic",
  description: "Who is on the site now, today's pages and where the readers came from.",
  robots: { index: false, follow: false },
};

type Session = { user: { accountType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN" } };

export default async function LivePage() {
  const me = await apiGetServer<Session>("/api/auth/me");
  if (!me) redirect("/en/login?next=/admin/live");

  // The role is read from the API on this request. Nothing is rendered for a session that is not an
  // admin, and the API refuses the numbers to anyone else even if this page is guessed at.
  if (me.user.accountType !== "ADMIN") redirect("/en/admin");

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-display text-[28px] font-semibold tracking-[-0.02em]">Live traffic</h1>
        <Link href="/admin" className="t-meta text-muted underline underline-offset-4">
          Back to the console
        </Link>
      </div>
      <p className="t-prose mt-2 max-w-[70ch] text-muted">
        Counted on the server as each page is served, so an ad blocker cannot hide a visit. No
        addresses, no accounts, and a session id that is a random number and nothing else.
      </p>
      <div className="mt-8">
        <LiveTraffic />
      </div>
    </div>
  );
}

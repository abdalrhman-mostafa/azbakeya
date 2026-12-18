import type { Metadata } from "next";
import { VerifyEmailPanel } from "@/components/AccountForms";
import { readParam } from "@/lib/browse";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Confirm Your Email",
  description: "Confirm the email address on your Azbakeya account.",
  robots: { index: false, follow: false },
};

export default async function VerifyEmailPage({ searchParams }: PageProps<"/verify-email">) {
  const sp = await searchParams;
  const token = readParam(sp.token);

  return (
    <div className="shell section flex justify-center pb-24">
      <div className="w-full max-w-md">
        <h1 className={pageTitle}>Confirm your email</h1>
        <p className="t-prose mt-3 text-brown-2">
          One click, and the address on your account is confirmed.
        </p>
        <div className="mt-6 border border-rule bg-cream-2 p-6">
          <VerifyEmailPanel token={token ?? null} />
        </div>
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/AccountForms";
import { readParam } from "@/lib/browse";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Choose a New Password",
  description: "Set a new password for your Azbakeya account.",
  robots: { index: false, follow: false },
};

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const sp = await searchParams;
  const token = readParam(sp.token);

  return (
    <div className="shell section flex justify-center pb-24">
      <div className="w-full max-w-md">
        <h1 className={pageTitle}>Choose a new password</h1>
        <p className="t-prose mt-3 text-brown-2">
          Eight characters or more, with at least one letter and one digit. Choosing it signs out
          every other device.
        </p>
        <div className="mt-6 border border-rule bg-cream-2 p-6">
          <ResetPasswordForm token={token ?? null} />
        </div>
      </div>
    </div>
  );
}

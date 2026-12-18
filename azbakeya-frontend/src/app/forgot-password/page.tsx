import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/AccountForms";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Forgot Password",
  description: "Ask for a link to choose a new Azbakeya password.",
};

export default function ForgotPasswordPage() {
  return (
    <div className="shell section flex justify-center pb-24">
      <div className="w-full max-w-md">
        <h1 className={pageTitle}>Forgot your password?</h1>
        <p className="t-prose mt-3 text-brown-2">
          Type the address on the account and we send one link to choose a new password. The link
          works once and expires in an hour.
        </p>
        <div className="mt-6 border border-rule bg-cream-2 p-6">
          <ForgotPasswordForm />
        </div>
      </div>
    </div>
  );
}

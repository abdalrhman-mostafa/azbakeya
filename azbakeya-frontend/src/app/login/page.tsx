import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "@/components/AuthForms";
import { BookmarkIcon } from "@/components/icons";

export const metadata: Metadata = {
  title: "Sign In",
  description: "Sign in to manage your listings, favorites and messages.",
};

export default function LoginPage() {
  return (
    <div className="mx-auto flex max-w-md flex-col px-4 py-14 sm:py-20">
      <div className="rounded-none bg-white p-7 border border-rule sm:p-8">
        <span className="flex size-11 items-center justify-center rounded-none bg-coral/12">
          <BookmarkIcon size={21} className="text-coral" />
        </span>
        <h1 className="mt-4 text-[26px] font-bold tracking-[-0.02em] text-charcoal">
          Welcome back
        </h1>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-taupe">
          Sign in to pick up your listings, saved books and messages.
        </p>

        <div className="mt-6">
          <LoginForm />
        </div>
      </div>

      <p className="mt-5 text-center text-[12.5px] text-taupe">
        Listing a book is free and Azbakeya takes no commission.{" "}
        <Link href="/about" className="font-semibold text-charcoal hover:underline">
          How it works
        </Link>
      </p>
    </div>
  );
}

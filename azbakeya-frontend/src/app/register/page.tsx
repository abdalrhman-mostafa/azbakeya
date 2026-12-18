import type { Metadata } from "next";
import { RegisterForm } from "@/components/AuthForms";
import { BookmarkIcon } from "@/components/icons";
import { readParam } from "@/lib/browse";

export const metadata: Metadata = {
  title: "Create an Account",
  description:
    "Join Azbakeya as a reader or a bookstore. Listing books is free and there is no commission.",
};

export default async function RegisterPage({
  searchParams,
}: PageProps<"/register">) {
  const sp = await searchParams;
  const type = readParam(sp.type);

  return (
    <div className="mx-auto max-w-lg px-4 py-14 sm:py-16">
      <div className="rounded-none bg-white p-7 border border-rule sm:p-8">
        <span className="flex size-11 items-center justify-center rounded-none bg-lavender/14">
          <BookmarkIcon size={21} className="text-lavender" />
        </span>
        <h1 className="mt-4 text-[26px] font-bold tracking-[-0.02em] text-charcoal">
          Create your account
        </h1>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-taupe">
          Individual sellers and bookstores both list for free. No listing fees,
          no commission, and you set every price yourself.
        </p>

        <div className="mt-6">
          <RegisterForm initialType={type} />
        </div>
      </div>
    </div>
  );
}

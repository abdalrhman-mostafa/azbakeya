import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "@/components/AuthForms";
import { readParam } from "@/lib/browse";
import { BookmarkIcon } from "@/components/icons";
import { t } from "@/lib/i18n/dictionary";

export const metadata: Metadata = {
  title: { absolute: "تسجيل الدخول — أزبكية" },
  description: "سجّل الدخول لترى عروضك وكتبك المحفوظة ورسائلك.",
  alternates: {
    canonical: "/ar/login",
    languages: { ar: "/ar/login", en: "/login", "x-default": "/ar/login" },
  },
  robots: { index: false, follow: false },
};

const GOOGLE_NOTICE: Record<string, string> = {
  "email-unverified":
    "Google did not confirm that address, so nothing was linked. Sign in with your password, or confirm the address with Google first.",
  failed: "The Google sign-in did not finish. Try again, or use your email and password.",
  "not-configured": "Google sign-in is not set up on this server. Use your email and password.",
  cancelled: "The Google sign-in was cancelled.",
};

export default async function ArabicLoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const googleNotice = GOOGLE_NOTICE[readParam(sp.google) ?? ""];

  return (
    <div className="mx-auto flex max-w-md flex-col px-4 py-14 sm:py-20">
      <div className="rounded-none bg-white p-7 border border-rule sm:p-8">
        <span className="flex size-11 items-center justify-center rounded-none bg-coral/12">
          <BookmarkIcon size={21} className="text-coral" />
        </span>
        <h1 className="mt-4 text-[26px] font-bold tracking-[-0.02em] text-charcoal">
          {t("ar", "auth.signInTitle")}
        </h1>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-taupe">
          {t("ar", "auth.signInIntro")}
        </p>

        {googleNotice && (
          <p
            role="alert"
            className="mt-5 border border-accent/40 bg-accent/8 px-3 py-2.5 text-[12.5px] leading-relaxed text-accent"
          >
            {googleNotice}
          </p>
        )}

        <div className="mt-6">
          <LoginForm />
        </div>
      </div>

      <p className="mt-5 text-center text-[12.5px] text-taupe">
        العرض مجاني، ولا نأخذ عمولة.{" "}
        <Link href="/ar/about" className="font-semibold text-charcoal hover:underline">
          كيف يعمل
        </Link>
      </p>
    </div>
  );
}

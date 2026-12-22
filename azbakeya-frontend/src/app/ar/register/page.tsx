import type { Metadata } from "next";
import Link from "next/link";
import { RegisterForm } from "@/components/AuthForms";
import { BookmarkIcon } from "@/components/icons";
import { readParam } from "@/lib/browse";
import { t } from "@/lib/i18n/dictionary";

export const metadata: Metadata = {
  title: { absolute: "إنشاء حساب — أزبكية" },
  description: "انضم إلى أزبكية قارئًا أو مكتبة. عرض الكتب مجاني، ولا نأخذ عمولة.",
  alternates: {
    canonical: "/ar/register",
    languages: { ar: "/ar/register", en: "/register", "x-default": "/ar/register" },
  },
  robots: { index: false, follow: false },
};

export default async function ArabicRegisterPage({ searchParams }: PageProps<"/register">) {
  const sp = await searchParams;
  const type = readParam(sp.type);

  return (
    <div className="mx-auto max-w-lg px-4 py-14 sm:py-16">
      <div className="rounded-none bg-white p-7 border border-rule sm:p-8">
        <span className="flex size-11 items-center justify-center rounded-none bg-lavender/14">
          <BookmarkIcon size={21} className="text-lavender" />
        </span>
        <h1 className="mt-4 text-[26px] font-bold tracking-[-0.02em] text-charcoal">
          {t("ar", "reg.title")}
        </h1>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-taupe">
          {t("ar", "reg.intro")}
        </p>

        <div className="mt-6">
          <RegisterForm initialType={type} />
        </div>
      </div>

      <p className="mt-5 text-center text-[12.5px] text-taupe">
        {t("ar", "reg.freeLine")}{" "}
        <Link href="/ar/about" className="font-semibold text-charcoal hover:underline">
          {t("ar", "reg.howItWorks")}
        </Link>
      </p>
    </div>
  );
}

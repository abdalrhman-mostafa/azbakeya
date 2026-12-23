import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SellForm } from "@/components/SellForm";
import { VerifyEmailNotice } from "@/components/VerifyEmailNotice";
import { apiGetServer } from "@/lib/api-server";
import { liveGenres, liveListing } from "@/lib/live";
import { liveLocations } from "@/lib/live-locations";
import { readParam } from "@/lib/browse";
import { pageTitle, pill, pillBase, pillSize, cx } from "@/lib/ui";

export const metadata: Metadata = {
  title: { absolute: "اعرض كتابك — أزبكية" },
  description:
    "اعرض كتابًا مستعملًا مجانًا. العرض مجاني، والسعر سعرك، والمشتري يتواصل معك مباشرة.",
  alternates: {
    canonical: "/ar/sell",
    languages: { ar: "/ar/sell", en: "/sell", "x-default": "/ar/sell" },
  },
};

export default async function ArabicSellPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const editingId = readParam(sp.id);

  const [locations, genres, me, limits] = await Promise.all([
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
    apiGetServer<{ cap: number | null; published: number; remaining: number | null }>(
      "/api/listings/limits",
    ),
  ]);

  // Selling needs an account, exactly as it does in English. There is no Arabic sign-in page yet,
  // so this lands on the English one and comes back here.
  if (!me) redirect("/ar/login?next=/ar/sell");

  const editing = editingId ? await liveListing(editingId) : null;
  const refused = Boolean(editingId) && (!editing || editing.sellerId !== me?.user.id);

  return (
    <div className="mx-auto max-w-[860px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>{editing ? "تعديل العرض" : "اعرض كتابك"}</h1>

      {refused ? (
        <div className="mt-6 border border-rule-2 bg-white p-6">
          <h2 className="text-[17px] font-bold text-charcoal">
            {editing ? "هذا العرض لصاحب كتاب آخر" : "هذا العرض غير موجود"}
          </h2>
          <p className="mt-2 max-w-md text-[13.5px] leading-relaxed text-taupe">
            {editing
              ? "لا يمكنك تعديل عرض لم تنشره أنت."
              : "ربما حُذف أو تغيّر رابطه."}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/ar/dashboard" className={cx(pillBase, pillSize.md, pill.lavender)}>
              عروضي
            </Link>
            <Link href="/ar/sell" className={cx(pillBase, pillSize.md, pill.oatmeal)}>
              اعرض كتابًا
            </Link>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
            املأ البيانات، وأضف صورة الغلاف. العرض مجاني، والسعر سعرك.
          </p>
          <p className="t-meta mt-2 text-muted">
            كتب كثيرة معًا؟{" "}
            <Link href="/ar/sell/bulk" className="underline hover:text-brown">
              استورد ملفًا
            </Link>
            .
          </p>
          <VerifyEmailNotice className="mt-6" />

          <div className="mt-6">
            <SellForm
              initial={editing ?? undefined}
              locations={locations}
              genres={genres}
              contact={{
                whatsapp: me?.user.whatsappNumber ?? null,
                facebook: me?.user.facebookUrl ?? null,
              }}
              homeDistrictId={me?.user.districtId ?? null}
              limits={limits ?? undefined}
            />
          </div>
        </>
      )}
    </div>
  );
}

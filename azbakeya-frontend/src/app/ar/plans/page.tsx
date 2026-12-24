import type { Metadata } from "next";
import Link from "next/link";
import { CheckIcon } from "@/components/icons";
import { API_ORIGIN } from "@/lib/api";
import { formatEgp } from "@/lib/format";
import { cx, pageTitle, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";
import { has, t, type StringId } from "@/lib/i18n/dictionary";
import { hrefFor } from "@/lib/i18n/locales";

export const metadata: Metadata = {
  title: { absolute: "خطط المكتبات — أزبكية" },
  description:
    "المكتبة تحصل على صفحة خاصة وكل كتبها في مكان واحد. وعرض الكتاب يبقى مجانيًا للقرّاء.",
  alternates: {
    canonical: "/ar/plans",
    languages: { ar: "/ar/plans", en: "/plans", "x-default": "/ar/plans" },
  },
};

/** What the API returns for a plan. The price and the cap are set in configuration, not in copy. */
interface Plan {
  id: number;
  code: string;
  name: string;
  priceEgp: number;
  listingCap: number | null;
  features: string;
}

/**
 * The tier's own name and the ceiling it sells come from the same response the prices come from.
 * The three codes the configuration uses have Arabic names in the dictionary; anything else shows
 * as the API spelled it rather than inventing a name for it.
 */
function tierName(code: string, fallback: string): string {
  const key = `plans.tier.${code}` as StringId;
  return has("ar", key) ? t("ar", key) : fallback;
}

function ceiling(cap: number | null): string {
  return cap === null
    ? t("ar", "plans.ceilingNone")
    : t("ar", "plans.ceiling").replace("{n}", String(cap));
}

function included(features: string): { shopPage: boolean; promoted: boolean } {
  try {
    const parsed = JSON.parse(features) as { shopPage?: boolean; promoted?: boolean };
    return { shopPage: parsed.shopPage !== false, promoted: parsed.promoted === true };
  } catch {
    return { shopPage: true, promoted: false };
  }
}

async function plans(): Promise<Plan[]> {
  try {
    const response = await fetch(`${API_ORIGIN}/api/plans`, { cache: "no-store" });
    if (!response.ok) return [];
    const body = (await response.json()) as { items: Plan[] };
    return body.items ?? [];
  } catch {
    // A page, not a checkout: an unreachable API shows the copy rather than an error.
    return [];
  }
}

export default async function ArabicPlansPage() {
  const items = await plans();

  return (
    <div className="mx-auto max-w-[980px] px-4 py-12 sm:px-6">
      <h1 className={pageTitle}>خطط المكتبات</h1>
      <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-charcoal/85">
        عرض الكتاب مجاني، ويبقى مجانيًا، لكل قارئ يبيع كتابًا هنا. الخطة للمكتبات: صفحة خاصة
        بالمكتبة، وكتبها في مكان واحد، وظهور أول للمشترين.
      </p>

      {items.length === 0 ? (
        <p className="mt-8 max-w-2xl text-[14px] leading-relaxed text-taupe">
          الخطط قيد الإعداد. راسلنا ونضع مكتبتك على خطة.
        </p>
      ) : (
        <ul className="mt-10 grid gap-4 sm:grid-cols-3">
          {items.map((plan) => {
            const features = included(plan.features);
            return (
              <li
                key={plan.id}
                className="flex flex-col rounded-none bg-white p-5 border border-rule"
              >
                <h2 className={sectionTitle}>{tierName(plan.code, plan.name)}</h2>
                {/* The number and the period are one string: a price that says "a month" in a
                    separate element can drift away from the number it belongs to. */}
                <p className="mt-2 text-[26px] font-semibold text-charcoal tabular-nums">
                  {plan.priceEgp === 0
                    ? "مجانًا"
                    : t("ar", "plans.price").replace("{price}", `${formatEgp(plan.priceEgp)} ج.م`)}
                </p>
                <ul className="mt-5 flex-1 space-y-2.5">
                  <li className="flex items-start gap-2.5 text-[13.5px] text-charcoal/85">
                    <CheckIcon size={15} className="mt-0.5 shrink-0 text-sage-ink" />
                    {ceiling(plan.listingCap)}
                  </li>
                  {features.shopPage && (
                    <li className="flex items-start gap-2.5 text-[13.5px] text-charcoal/85">
                      <CheckIcon size={15} className="mt-0.5 shrink-0 text-sage-ink" />
                      صفحة للمكتبة باسمها ووصفها وكل كتبها
                    </li>
                  )}
                  {features.promoted && (
                    <li className="flex items-start gap-2.5 text-[13.5px] text-charcoal/85">
                      <CheckIcon size={15} className="mt-0.5 shrink-0 text-sage-ink" />
                      كتبك تظهر أولًا في التصفح، بعلامة «مميز»
                    </li>
                  )}
                  <li className="flex items-start gap-2.5 text-[13.5px] text-charcoal/85">
                    <CheckIcon size={15} className="mt-0.5 shrink-0 text-sage-ink" />
                    بلا عمولة على البيع، دائمًا
                  </li>
                </ul>

                <Link
                  href={hrefFor("ar", "/register?type=bookstore")}
                  className={cx(
                    pillBase,
                    pillSize.md,
                    "mt-6 justify-center",
                    plan.priceEgp === 0 ? pill.oatmeal : pill.coral,
                  )}
                >
                  {plan.priceEgp === 0 ? "ابدأ مجانًا" : "اطلب هذه الخطة"}
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <section className="mt-10 rounded-none bg-white p-6 border border-rule sm:p-8">
        <h2 className={sectionTitle}>كيف يتم الدفع</h2>
        <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-charcoal/85">
          لا يوجد دفع على الموقع بعد. تُرتَّب الخطة معنا مباشرة وتُفعَّل لمكتبتك، وتسري من يوم
          بدئها إلى يوم انتهائها. وعند انتهائها تحتفظ المكتبة بكتبها وتعود إلى حدود المجانية: لا
          يُحذف شيء.
        </p>
        <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-charcoal/85">
          القرّاء لا يدفعون مقابل العرض، والخطة لا تحجب كتابًا أبدًا.
        </p>
      </section>
    </div>
  );
}

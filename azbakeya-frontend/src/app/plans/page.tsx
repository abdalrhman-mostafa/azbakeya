import type { Metadata } from "next";
import { languageAlternates } from "@/lib/seo";
import { CheckIcon } from "@/components/icons";
import { API_ORIGIN } from "@/lib/api";
import { formatEgp } from "@/lib/format";
import { PlanRequestButton } from "@/components/PlanRequestButton";
import { pageTitle, sectionTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Plans for bookstores",
  description:
    "A bookshop gets its own page and its books in one place. Listing a book stays free for readers.",
  // The page stays built and reachable by link, but nothing points at it while a plan cannot be
  // bought: an indexed page nobody can act on is worse than no page.
  robots: { index: false, follow: false },
  alternates: {
    canonical: "/plans",
    languages: languageAlternates("/ar/plans", "/plans"),
  },
};

/** What the API returns for a plan. The price and the cap are his to set in configuration. */
interface Plan {
  id: number;
  code: string;
  name: string;
  priceEgp: number;
  listingCap: number | null;
  features: string;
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
    // The plans page is a page, not a checkout: an unreachable API shows the copy, not an error.
    return [];
  }
}

export default async function PlansPage() {
  const items = await plans();

  return (
    <div className="mx-auto max-w-[980px] px-4 py-12 sm:px-6">
      <h1 className={pageTitle}>Plans for bookstores</h1>
      <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-charcoal/85">
        Listing a book is free, and stays free, for every reader who sells a book
        here. A plan is for a bookshop: it gives the shop a page of its own, keeps
        its books together in one place, and puts them in front of buyers first.
      </p>

      {items.length === 0 ? (
        <p className="mt-8 max-w-2xl text-[14px] leading-relaxed text-taupe">
          Plans are being set up. Write to us and we will put your shop on one.
        </p>
      ) : (
        <ul className="mt-10 grid gap-4 sm:grid-cols-3">
          {items.map((plan) => {
            const features = included(plan.features);
            return (
              <li
                key={plan.id}
                className="flex flex-col rounded-none bg-white p-6 border border-rule"
              >
                <h2 className={sectionTitle}>{plan.name}</h2>
                {/* The number and the period are one string: a price that says "a month" in a
                    separate element can drift away from the number it belongs to. */}
                <p className="mt-2 text-[26px] font-semibold text-charcoal tabular-nums">
                  {plan.priceEgp === 0
                    ? "Free"
                    : `${formatEgp(plan.priceEgp)} EGP a month`}
                </p>

                <ul className="mt-5 flex-1 space-y-2.5">
                  <li className="flex items-start gap-2.5 text-[13.5px] text-charcoal/85">
                    <CheckIcon size={15} className="mt-0.5 shrink-0 text-sage-ink" />
                    {plan.listingCap === null
                      ? "No limit on how many books you list"
                      : `Up to ${plan.listingCap} books at a time`}
                  </li>
                  {features.shopPage && (
                    <li className="flex items-start gap-2.5 text-[13.5px] text-charcoal/85">
                      <CheckIcon size={15} className="mt-0.5 shrink-0 text-sage-ink" />
                      A shop page with your name, your description and every book you have
                    </li>
                  )}
                  {features.promoted && (
                    <li className="flex items-start gap-2.5 text-[13.5px] text-charcoal/85">
                      <CheckIcon size={15} className="mt-0.5 shrink-0 text-sage-ink" />
                      Your books come first in Browse, marked as promoted
                    </li>
                  )}
                </ul>

                <PlanRequestButton
                  planCode={plan.code}
                  planName={plan.name}
                  label={plan.priceEgp === 0 ? "Start free" : "Ask for this plan"}
                  tone={plan.priceEgp === 0 ? "free" : "paid"}
                />
              </li>
            );
          })}
        </ul>
      )}

      <section className="mt-10 rounded-none bg-white p-6 border border-rule sm:p-8">
        <h2 className={sectionTitle}>How paying works</h2>
        <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-charcoal/85">
          There is no checkout on the site yet. A plan is arranged directly with us
          and switched on for your shop, and it runs from the day it starts to the
          day it ends. When it ends, your shop keeps its books and goes back to the
          free limits: nothing is deleted.
        </p>
        <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-charcoal/85">
          Readers never pay to list, and a plan never hides a book behind it.
        </p>
      </section>
    </div>
  );
}

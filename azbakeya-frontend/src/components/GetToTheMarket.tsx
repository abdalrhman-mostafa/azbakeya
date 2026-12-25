import { ArrowForwardIcon, MapPinIcon } from "@/components/icons";
import { t, type StringId } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { market, marketMapHref } from "@/lib/market";

/**
 * "ازاي تروح؟": the market the site is named after, on the home page.
 *
 * A visitor who has only ever bought a book online has no idea that Azbakeya is a place, let alone
 * which corner of Cairo it is on. So the home page ends on it: the name, the address as it is
 * written on the street, how the metro reaches it, and a link that opens the place in a map.
 *
 * The address and the transport line are facts about a real place, so they live in lib/market.ts
 * with their sources, not in this file: a market that moves is one file to correct.
 */
export function GetToTheMarket({ locale }: { locale: Locale }) {
  const ar = locale === "ar";
  const tr = (id: StringId) => t(locale, id);

  const rows: { label: string; value: string }[] = [
    { label: tr("market.place"), value: market.name[locale] },
    { label: tr("market.address"), value: market.address[locale] },
    { label: tr("market.transport"), value: market.transport[locale] },
  ];

  return (
    <section className="section phone-section">
      <div className="section-head">
        <h2 className="t-h2 text-brown">{tr("market.heading")}</h2>
        <p className="t-label text-muted">{tr("market.label")}</p>
      </div>

      <div className="grid gap-8 border-t border-brown pt-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-start lg:gap-12">
        <div>
          <p className="t-prose max-w-[54ch] text-brown-2">{tr("market.lead")}</p>

          {/* the address as a ruled entry, the same block the book page uses for its own facts */}
          <dl className="biblio mt-5">
            {rows.map((row) => (
              <div key={row.label} className="biblio-row">
                <dt className="t-label text-muted">{row.label}</dt>
                <dd className="t-body-sm break-words text-brown">{row.value}</dd>
              </div>
            ))}
          </dl>

          <a
            href={marketMapHref}
            target="_blank"
            rel="noreferrer noopener"
            className="t-label mt-4 inline-flex items-center gap-1.5 border-b border-rule pb-0.5 text-brown-2 transition-colors duration-[140ms] hover:border-brown hover:text-brown"
          >
            {tr("market.map")}
            <ArrowForwardIcon size={12} />
          </a>
        </div>

        {/* the plate: the market's name set the way the site sets a shop's, not a map screenshot */}
        <div className="border border-rule-2 bg-cream-2 p-2">
          <div className="border border-rule px-5 py-7 text-center">
            <p className="t-label text-muted">{tr("market.plate")}</p>
            <p
              dir={ar ? "rtl" : "ltr"}
              className={cxPlate(ar)}
            >
              {market.name[locale]}
            </p>
            <p className="t-meta mt-3 inline-flex items-center gap-1.5 text-muted">
              <MapPinIcon size={13} />
              {market.address[locale]}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/** The name is the one display line here: Ruqaa for the Arabic, the site's display face for English. */
function cxPlate(ar: boolean): string {
  return ar
    ? "font-ruqaa mt-3 text-[30px] leading-[1.7] text-brown"
    : "font-display mt-3 text-[26px] leading-[1.2] font-semibold tracking-[-0.02em] text-brown";
}

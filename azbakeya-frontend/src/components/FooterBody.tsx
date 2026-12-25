"use client";

import Link from "next/link";
import { Wordmark } from "@/components/Wordmark";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { hrefFor } from "@/lib/i18n/locales";
import { useLocale } from "@/lib/i18n/use-locale";

import type { Channel, ChannelKind } from "@/lib/site-contact";

/**
 * Each channel's name in the page's language, keyed by the channel itself so a new network cannot
 * be added without a word for it in both tables.
 */
const CHANNEL_WORD: Record<Exclude<ChannelKind, "email">, StringId> = {
  facebook: "footer.channel.facebook",
  instagram: "footer.channel.instagram",
  whatsapp: "footer.channel.whatsapp",
};

const COLUMNS: { title: StringId; links: { id: StringId; href: string }[] }[] = [
  {
    title: "footer.marketplace",
    links: [
      { id: "nav.browse", href: "/browse" },
      { id: "nav.sell", href: "/sell" },
      { id: "footer.bookstores", href: "/browse?sellerType=Bookstore" },
      { id: "footer.exchanges", href: "/exchanges" },
    ],
  },
  {
    title: "footer.about",
    links: [
      { id: "nav.about", href: "/about" },
      { id: "footer.marketGuide", href: "/azbakeya-book-market" },
      { id: "footer.contact", href: "/about#contact" },
      { id: "footer.help", href: "/about#help" },
      { id: "footer.trust", href: "/about#trust" },
    ],
  },
  {
    title: "footer.legal",
    links: [
      { id: "footer.terms", href: "/about#terms" },
      { id: "footer.privacy", href: "/about#privacy" },
      { id: "footer.rules", href: "/about#rules" },
      { id: "footer.report", href: "/about#trust" },
    ],
  },
];

/**
 * The footer's words, in the language of the page. The channels come from the host's environment,
 * so the server component around this one reads them and hands them over.
 */
export function FooterBody({ channels }: { channels: Channel[] }) {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const hasContact = channels.length > 0;
  const ar = locale === "ar";

  return (
    <footer className="mt-20 border-t border-rule-2">
      {/* On a phone the brand takes the full width and the three link groups sit in two columns
          under it, which is what he asked for and what the desktop already had in four. The grid
          follows the page's own direction, so the group that reads first is the right-hand one in
          Arabic without any extra rule. */}
      <div className="mx-auto grid max-w-[var(--shell)] grid-cols-2 gap-x-6 gap-y-10 px-4 py-12 sm:px-6 md:grid-cols-[1.6fr_1fr_1fr_1fr] md:gap-10">
        <div className="col-span-2 md:col-span-1">
          <Wordmark label={tr("aria.azbakeya")} />
          <p className="mt-4 max-w-64 text-[13px] leading-relaxed text-brown-2">
            {tr("footer.tagline")}
          </p>
          <p className="mt-4 max-w-64 border-t border-rule pt-3 text-[11px] leading-relaxed text-muted">
            {tr("footer.prices")}
          </p>
        </div>

        {COLUMNS.map((column) => (
          <div key={column.title}>
            <h2 className="lbl">{tr(column.title)}</h2>
            <ul className="mt-3 space-y-1">
              {column.links
                .filter((link) => hasContact || link.href !== "/about#contact")
                .map((link) => (
                  <li key={link.id}>
                    <Link
                      href={hrefFor(locale, link.href)}
                      className="flex min-h-11 items-center text-[12px] text-brown-2 transition-colors duration-[140ms] ease-out hover:text-brown"
                    >
                      {tr(link.id)}
                    </Link>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="border-t border-rule">
        <div className="mx-auto flex max-w-[var(--shell)] flex-col gap-2 px-4 py-5 text-[0.8125rem] text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className={ar ? "" : "tracking-[0.14em] uppercase"}>{tr("footer.copyright")}</p>
          <p className={ar ? "" : "normal-case tracking-[0.04em]"}>{tr("footer.colophon")}</p>
          {channels.length > 0 && (
            <ul className="flex flex-wrap items-center gap-5">
              {channels.map((item) => (
                <li key={item.label}>
                  <a
                    href={hrefFor(locale, item.href)}
                    rel="noreferrer noopener"
                    target="_blank"
                    className="transition-colors duration-[140ms] hover:text-brown"
                  >
                    {/* A channel is named in the page's language, not in the network's: an
                        Arabic footer says فيسبوك, and the address is never the label. */}
                    {item.kind === "email" ? item.label : tr(CHANNEL_WORD[item.kind])}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </footer>
  );
}

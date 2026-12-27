import type { Metadata } from "next";
import { languageAlternates } from "@/lib/seo";
import Link from "next/link";
import { BookIcon, CheckIcon, MessageIcon, ShieldIcon } from "@/components/icons";
import { cx, pageTitle, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";
import { allChannels } from "@/lib/site-contact";

export const metadata: Metadata = {
  title: "About us",
  description:
    "Azbakeya is a second-hand book marketplace built on the idea that a book should keep moving between readers. No commission, no price changes, direct contact.",
  alternates: {
    canonical: "/en/about",
    languages: languageAlternates("/about"),
  },
};

const RULES = [
  "Listing a book is free, for individuals and for bookstores.",
  "Azbakeya takes no commission when a book sells.",
  "Sellers set their own prices and the platform never changes them.",
  "Buyers contact sellers directly to arrange the handover.",
  "Exchanges are first class: a swap needs no money at all.",
];

export default function AboutPage() {
  // Every contact route comes from the environment: the section lists the ones that exist and is
  // not rendered at all when none do, so no placeholder address reaches the page.
  const channels = allChannels();

  return (
    <div className="mx-auto max-w-[860px] px-4 py-12 sm:px-6">
      <h1 className={pageTitle}>About Azbakeya</h1>
      <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-charcoal/85">
        Azbakeya is named after the Cairo street that has sold second-hand books
        for more than a century. We built the online version of that street: a
        place where a finished book finds its next reader instead of a shelf.
      </p>

      <section id="rules" className="mt-10 rounded-none bg-white p-6 border border-rule sm:p-8">
        <h2 className={sectionTitle}>How it works</h2>
        <ul className="mt-4 space-y-2.5">
          {RULES.map((rule) => (
            <li key={rule} className="flex items-start gap-2.5 text-[14px] text-charcoal/85">
              <CheckIcon size={16} className="mt-0.5 shrink-0 text-sage-ink" />
              {rule}
            </li>
          ))}
        </ul>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          {[
            {
              icon: <BookIcon size={18} />,
              title: "List",
              body: "Title, condition, your price, photos. Drafts save as you go in this browser.",
            },
            {
              icon: <MessageIcon size={18} />,
              title: "Talk",
              body: "Buyers reach you on WhatsApp or Facebook, not through a cart.",
            },
            {
              icon: <ShieldIcon size={18} />,
              title: "Meet",
              body: "You agree the place and the price. No payment passes through us.",
            },
          ].map((step) => (
            <div key={step.title} className="rounded-none bg-oatmeal p-4">
              <span className="flex size-9 items-center justify-center rounded-none bg-cream-2 text-brown">
                {step.icon}
              </span>
              <p className="mt-2.5 text-[13.5px] font-semibold text-charcoal">
                {step.title}
              </p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-taupe">
                {step.body}
              </p>
            </div>
          ))}
        </div>

        <Link
          href="/en/sell"
          className={cx(pillBase, pillSize.md, pill.coral, "mt-6")}
        >
          List a book for free
        </Link>
      </section>

      <section id="trust" className="mt-8 rounded-none bg-white p-6 border border-rule sm:p-8">
        <h2 className={sectionTitle}>Trust and safety</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-charcoal/85">
          Every listing carries a Report Listing link. Moderators review reports
          and can hide a listing while they look into it. Verified Bookstore
          badges mark shops we have checked, and no badge is sold.
        </p>
      </section>

      <section id="help" className="mt-8 rounded-none bg-white p-6 border border-rule sm:p-8">
        <h2 className={sectionTitle}>Help center</h2>
        <dl className="mt-4 space-y-4">
          {[
            {
              q: "Does Azbakeya take a cut?",
              a: "No. Listing is free and there is no commission on a sale. Optional bookstore subscriptions and promoted listings are separate services and never change a book's price.",
            },
            {
              q: "How do I pay for a book?",
              a: "You arrange it directly with the seller, usually in cash at the handover. Azbakeya does not process payments.",
            },
            {
              q: "Can I swap instead of selling?",
              a: "Yes. Choose Exchange or Sale or Exchange when you list, and buyers can propose a swap from the listing page.",
            },
          ].map((item) => (
            <div key={item.q}>
              <dt className="text-[14px] font-semibold text-charcoal">{item.q}</dt>
              <dd className="mt-1 text-[13.5px] leading-relaxed text-taupe">
                {item.a}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {channels.length > 0 && (
        <section id="contact" className="mt-8 rounded-none bg-white p-6 border border-rule sm:p-8">
          <h2 className={sectionTitle}>Contact us</h2>
          <p className="mt-2 text-[14px] leading-relaxed text-charcoal/85">
            Questions, bugs or a listing that needs a second look:
          </p>
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
            {channels.map((channel) => (
              <li key={channel.href}>
                <a
                  href={channel.href}
                  rel="noreferrer noopener"
                  target={channel.href.startsWith("mailto:") ? undefined : "_blank"}
                  className="font-semibold text-brown underline"
                >
                  {channel.label}
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[14px] leading-relaxed text-charcoal/85">We answer on weekdays.</p>
        </section>
      )}

      <section id="terms" className="mt-8 rounded-none bg-white p-6 border border-rule sm:p-8">
        <h2 className={sectionTitle}>Terms of Service</h2>
        <p className="mt-2 text-[13.5px] leading-relaxed text-taupe">
          Sellers confirm they own the copy they list and describe its condition
          honestly. Buyers and sellers agree the price, the meeting place and the
          handover between themselves. Azbakeya is a noticeboard, not a party to
          the sale, and does not handle payment, shipping or refunds.
        </p>
      </section>

      <section id="privacy" className="mt-8 rounded-none bg-white p-6 border border-rule sm:p-8">
        <h2 className={sectionTitle}>Privacy Policy</h2>
        <p className="mt-2 text-[13.5px] leading-relaxed text-taupe">
          Your name, governorate, district and the contact details you choose to
          publish appear on your listings. We do not sell personal data. Reports
          are visible only to moderators, and a seller is never told who reported
          them.
        </p>
        <p className="mt-2 text-[13.5px] leading-relaxed text-taupe">
          We use Google Analytics cookies to see which pages get visited, and that
          data is not sold.
        </p>
      </section>
    </div>
  );
}

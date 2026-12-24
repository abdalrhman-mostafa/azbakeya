import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { articleJsonLd, faqJsonLd, languageAlternates } from "@/lib/seo";
import { card, cx, pill, pillBase, pillSize } from "@/lib/ui";

const PATH = "/azbakeya-book-market";

export const metadata: Metadata = {
  title: "The Azbakeya Book Market, Cairo",
  description:
    "A guide to Sour El-Azbakeya, Cairo's second-hand book market: where it sits by the Ataba metro station, what you find there, and how to buy from it.",
  alternates: {
    canonical: PATH,
    languages: languageAlternates("/ar/azbakeya-book-market", PATH),
  },
  openGraph: {
    type: "article",
    title: "The Azbakeya Book Market, Cairo",
    description:
      "Where the Azbakeya book market is, what you find there, and how to buy a second-hand book in central Cairo.",
    url: PATH,
    siteName: "Azbakeya",
    images: [{ url: "/og/azbakeya.png", width: 1200, height: 630, alt: "Azbakeya, the second-hand book market of Cairo, online" }],
    locale: "en_GB",
  },
};

const FOUND = [
  "Novels, poetry and collected works",
  "History, politics and philosophy",
  "Religious and classical texts",
  "University references and school books",
  "Old magazines and single issues",
  "Children's books",
  "Dictionaries and language courses",
];

const HOW_TO_BUY = [
  {
    title: "Check the copy before you pay",
    body: "Turn the pages, look at the cover and the binding, and watch for a torn page or a pen mark in the margins.",
  },
  {
    title: "The price follows condition and rarity",
    body: "An old or first edition of a book can cost several times what a common copy of the same title costs.",
  },
  {
    title: "Ask the price first",
    body: "Ask before you spend ten minutes looking, and if you are buying more than one book, ask for a price for the lot.",
  },
  {
    title: "The sellers buy too",
    body: "Many of the kiosks buy used books or trade for them, so bring the ones you have finished with.",
  },
];

const FAQ = [
  {
    question: "Where is the Azbakeya book market?",
    answer:
      "In central Cairo, beside the north-east entrance of the Ataba metro station. Ataba is the nearest station, and the kiosks are a few minutes' walk from it.",
  },
  {
    question: "Are the books new or second-hand?",
    answer:
      "Mostly second-hand, with old and rare copies, school and university books, and old magazines. There are new books too, at prices below the shops.",
  },
  {
    question: "Can I sell books there?",
    answer:
      "Yes. Many of the kiosks buy used books or trade for them, and the price depends on the book and its condition.",
  },
  {
    question: "How do I find one particular book in the market?",
    answer:
      "Ask for it by title or by subject. The sellers know what they hold, and most will point you to the kiosk that may have it.",
  },
];

export default function AzbakeyaMarketPage() {
  return (
    <div className="shell section pb-24">
      <JsonLd
        data={[
          articleJsonLd({
            headline: "The Azbakeya Book Market, Cairo",
            description:
              "A guide to Sour El-Azbakeya: where it sits by the Ataba metro station, what it sells, and how to buy from it.",
            path: PATH,
            locale: "en",
            published: "2026-12-24",
            modified: "2026-12-24",
          }),
          faqJsonLd(FAQ),
        ]}
      />

      <header className="border-b border-rule-2 pb-8">
        <p className="t-label text-muted">A place in Cairo</p>
        <h1 className="t-display mt-4 text-brown">The Azbakeya Book Market</h1>
        <p className="t-prose mt-5 max-w-[560px] text-brown-2">
          In central Cairo, a few steps from the Ataba metro station, a second-hand book market has
          stood for more than a century. This is Sour El-Azbakeya: where people go for an old book,
          an edition that is no longer printed, or a school book at a small price.
        </p>
      </header>

      <div className="grid-12 mt-10 gap-y-12">
        <article className="lg:col-span-7 lg:border-e lg:border-rule lg:pe-12">
          <section>
            <h2 className="t-h2 text-brown">What the market is</h2>
            <p className="t-prose mt-3 text-brown-2">
              Sour El-Azbakeya is rows of kiosks side by side, separated by narrow passages, selling
              mostly second-hand books alongside old and rare copies. The seller stands among the
              books, knows what is there, and is asked for a title or a subject and points the way.
            </p>
            <p className="t-prose mt-3 text-brown-2">
              The books are mostly Arabic, with a corner of English and French, and old issues of
              magazines and newspapers. It is the oldest and best known second-hand book market in
              Cairo, and where people go for a book the shops no longer carry.
            </p>
          </section>

          <section className="mt-10">
            <h2 className="t-h2 text-brown">What you find there</h2>
            <ul className="mt-4 divide-y divide-rule border-y border-rule">
              {FOUND.map((item) => (
                <li key={item} className="t-meta py-2.5 text-brown-2">
                  {item}
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-10">
            <h2 className="t-h2 text-brown">Where it is, and how to get there</h2>
            <p className="t-prose mt-3 text-brown-2">
              The market sits beside the north-east entrance of the Ataba metro station, in central
              Cairo. Ataba is the nearest station, and the kiosks are a few minutes&rsquo; walk from it.
              The area is busy most of the day and quietest early in the morning.
            </p>
            <p className="t-prose mt-3 text-brown-2">
              The kiosks keep no shared hours. Most open in the daytime and stay into the evening,
              and some close earlier than others.
            </p>
          </section>

          <section className="mt-10">
            <h2 className="t-h2 text-brown">How to buy</h2>
            <div className="mt-4 space-y-4">
              {HOW_TO_BUY.map((item, index) => (
                <div key={item.title} className="border-s-2 border-rule-2 ps-4">
                  <p className="t-label text-muted">{String(index + 1).padStart(2, "0")}</p>
                  <p className="mt-1 text-[15px] font-semibold text-brown">{item.title}</p>
                  <p className="t-meta mt-1 text-brown-2">{item.body}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="mt-10">
            <h2 className="t-h2 text-brown">Why it carries that name</h2>
            <p className="t-prose mt-3 text-brown-2">
              The name comes from the Mamluk emir Azbak, in the fifteenth century, and later became
              the name of the whole district. The &ldquo;sour&rdquo;, the wall, is said to be the
              garden wall the sellers once stood against with their books.
            </p>
          </section>

          <section className="mt-10">
            <h2 className="t-h2 text-brown">The market today</h2>
            <p className="t-prose mt-3 text-brown-2">
              In 2025 the market was reorganised and reopened in its new form: ordered kiosks and
              wider passages, with the same books. It is still what it was, the place people go for
              a book at a fair price, or for the copy they have been looking for for years.
            </p>
          </section>

          <section className="mt-10">
            <h2 className="t-h2 text-brown">Azbakeya online</h2>
            <p className="t-prose mt-3 text-brown-2">
              This site carries the name of that place and does the same thing online: it gathers
              second-hand books listed by their owners and by bookshops across Egypt, leaves the
              price to the seller, and lets the buyer talk to them directly. No money passes through
              us and we never change a price.
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <Link href="/browse" className={cx(pillBase, pillSize.md, pill.accent)}>
                Browse the books
              </Link>
              <Link href="/sell" className={cx(pillBase, pillSize.md, pill.outline)}>
                List your book
              </Link>
            </div>
          </section>
        </article>

        <aside className="lg:col-span-4 lg:col-start-9">
          <div className={cx(card, "p-5")}>
            <p className="t-label text-muted">The file</p>
            <dl className="mt-3 divide-y divide-rule">
              {[
                { k: "Where", v: "Central Cairo, beside the Ataba metro station" },
                { k: "Nearest station", v: "Ataba" },
                { k: "What it sells", v: "Second-hand, old and rare books, magazines, references" },
                { k: "Prices", v: "Starting small, rising with rarity" },
                { k: "Language", v: "Mostly Arabic, some English and French" },
              ].map((row) => (
                <div key={row.k} className="py-2.5">
                  <dt className="t-label text-muted">{row.k}</dt>
                  <dd className="mt-1 text-[13.5px] text-brown-2">{row.v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </aside>
      </div>

      <section className="mt-14 border-t border-rule-2 pt-8">
        <h2 className="t-h2 text-brown">Questions</h2>
        <dl className="mt-4 divide-y divide-rule">
          {FAQ.map((item) => (
            <div key={item.question} className="py-4">
              <dt className="text-[15px] font-semibold text-brown">{item.question}</dt>
              <dd className="t-prose mt-1.5 text-brown-2">{item.answer}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { articleJsonLd, faqJsonLd, languageAlternates } from "@/lib/seo";
import { card, cx, pill, pillBase, pillSize } from "@/lib/ui";

const PATH = "/ar/azbakeya-book-market";

export const metadata: Metadata = {
  title: { absolute: "سور الأزبكية: سوق الكتب المستعملة في القاهرة — أزبكية" },
  description:
    "دليل سور الأزبكية: أين يقع بجوار محطة مترو العتبة، وماذا تجد فيه من كتب مستعملة وقديمة ونادرة، وكيف تشتري وتساوم، وكيف تصل إليه.",
  alternates: {
    canonical: PATH,
    languages: languageAlternates(PATH, "/azbakeya-book-market"),
  },
  openGraph: {
    type: "article",
    title: "سور الأزبكية: سوق الكتب المستعملة في القاهرة",
    description:
      "أين يقع سور الأزبكية، وماذا تجد فيه، وكيف تشتري منه كتابًا مستعملًا في وسط القاهرة.",
    url: PATH,
    siteName: "أزبكية",
    images: [{ url: "/og/azbakeya.png", width: 1200, height: 630, alt: "أزبكية، سوق الكتب المستعملة في القاهرة" }],
    locale: "ar_EG",
  },
};

const FOUND = [
  "الروايات والدواوين والشعر",
  "كتب التاريخ والفكر والفلسفة",
  "الكتب الدينية والتراثية",
  "المراجع الجامعية والكتب المدرسية",
  "المجلات القديمة والأعداد المفردة",
  "كتب الأطفال وقصصهم",
  "القواميس وكتب تعليم اللغات",
];

const HOW_TO_BUY = [
  {
    title: "افحص النسخة قبل الدفع",
    body: "اقلب الصفحات، وانظر إلى الغلاف والتجليد، ولاحظ أي قطع أو كتابة بقلم في الهوامش.",
  },
  {
    title: "السعر يتبع الحالة والندرة",
    body: "نسخة قديمة أو أولى من كتاب قد تساوي أضعاف نسخة شائعة من الكتاب نفسه، والحالة وحدها تغيّر السعر.",
  },
  {
    title: "اسأل عن السعر أولًا",
    body: "اسأل قبل أن تفحص طويلًا، وإذا اشتريت أكثر من كتاب فاطلب سعرًا واحدًا للجميع.",
  },
  {
    title: "البائع يشتري أيضًا",
    body: "كثير من أصحاب الأكشاك يشترون الكتب المستعملة أو يقايضونها، فخذ معك ما انتهيت منه.",
  },
];

const FAQ = [
  {
    question: "أين يقع سور الأزبكية؟",
    answer:
      "في وسط القاهرة، بجوار المدخل الشمالي الشرقي لمحطة مترو العتبة. أقرب محطة هي العتبة، ومنها دقائق سيرًا إلى الأكشاك.",
  },
  {
    question: "هل كتب سور الأزبكية جديدة أم مستعملة؟",
    answer:
      "معظمها مستعمل، وفيه نسخ قديمة ونادرة، وكتب مدرسية وجامعية، ومجلات قديمة. وفيه أيضًا كتب جديدة بأسعار أقل من أسعار المكتبات.",
  },
  {
    question: "هل يمكن بيع الكتب في سور الأزبكية؟",
    answer:
      "نعم. كثير من أصحاب الأكشاك يشترون الكتب المستعملة أو يقايضونها، والسعر يتوقف على الكتاب وحالته.",
  },
  {
    question: "كيف أجد كتابًا معينًا في السوق؟",
    answer:
      "اسأل عنه بالاسم أو بالموضوع. الباعة يعرفون ما عندهم، وكثير منهم يدلّك على الكشك الذي قد يوجد فيه الكتاب.",
  },
];

export default function AzbakeyaMarketPage() {
  return (
    <div className="shell section pb-24">
      <JsonLd
        data={[
          articleJsonLd({
            headline: "سور الأزبكية: سوق الكتب المستعملة في القاهرة",
            description:
              "دليل سور الأزبكية: موقعه بجوار محطة مترو العتبة، وما يُباع فيه من كتب مستعملة وقديمة، وكيف تشتري منه.",
            path: PATH,
            locale: "ar",
            published: "2026-12-24",
            modified: "2026-12-24",
          }),
          faqJsonLd(FAQ),
        ]}
      />

      <header className="border-b border-rule-2 pb-8">
        <p className="t-label text-muted">دليل المكان</p>
        <h1 className="t-display mt-4 text-brown">سور الأزبكية</h1>
        <p className="t-prose mt-5 max-w-[560px] text-brown-2">
          في وسط القاهرة، على بعد خطوات من محطة مترو العتبة، يقف سوق للكتب المستعملة منذ أكثر من
          قرن. هذا هو سور الأزبكية: المكان الذي يقصده من يبحث عن كتاب قديم، أو نسخة لم تعد تُطبع،
          أو كتاب مدرسي بثمن بسيط.
        </p>
      </header>

      <div className="grid-12 mt-10 gap-y-12">
        <article className="lg:col-span-7 lg:border-e lg:border-rule lg:pe-12">
          <section>
            <h2 className="t-h2 text-brown">ما هو سور الأزبكية</h2>
            <p className="t-prose mt-3 text-brown-2">
              سور الأزبكية صفوف من الأكشاك المتجاورة، تفصل بينها ممرات ضيقة، تعرض كتبًا مستعملة في
              معظمها، مع نسخ قديمة ونادرة. يقف صاحب الكشك بين كتبه ويعرف ما عنده، ويسأله الناس عن
              الكتاب بالاسم أو بالموضوع فيدلهم عليه.
            </p>
            <p className="t-prose mt-3 text-brown-2">
              كتب السوق عربية في الغالب، وفيها ركن بالإنجليزية والفرنسية، ونسخ قديمة من المجلات
              والصحف. وهو أقدم سوق للكتب المستعملة في القاهرة وأشهرها، ووجهة من يبحث عن كتاب لا
              يجده في المكتبات.
            </p>
          </section>

          <section className="mt-10">
            <h2 className="t-h2 text-brown">ماذا تجد فيه</h2>
            <ul className="mt-4 divide-y divide-rule border-y border-rule">
              {FOUND.map((item) => (
                <li key={item} className="t-meta py-2.5 text-brown-2">
                  {item}
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-10">
            <h2 className="t-h2 text-brown">أين يقع وكيف تصل إليه</h2>
            <p className="t-prose mt-3 text-brown-2">
              السوق بجوار المدخل الشمالي الشرقي لمحطة مترو العتبة، في وسط القاهرة. أقرب محطة هي
              العتبة، ومنها دقائق سيرًا إلى الأكشاك. المنطقة مزدحمة في معظم اليوم، وأهدأ ما تكون
              في الصباح الباكر.
            </p>
            <p className="t-prose mt-3 text-brown-2">
              لا توجد مواعيد موحدة لكل الأكشاك؛ معظمها يفتح نهارًا ويعمل حتى المساء، وبعضها يغلق
              أبكر من غيره.
            </p>
          </section>

          <section className="mt-10">
            <h2 className="t-h2 text-brown">كيف تشتري</h2>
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
            <h2 className="t-h2 text-brown">لماذا هذا الاسم</h2>
            <p className="t-prose mt-3 text-brown-2">
              الاسم من الأمير المملوكي أزبك، في القرن الخامس عشر، ثم صار اسمًا للحي كله. أما
              «السور» فيُقال إنه سور الحديقة التي كان الباعة يقفون عنده بكتبهم قبل أن يصبح السوق
              ما هو عليه اليوم.
            </p>
          </section>

          <section className="mt-10">
            <h2 className="t-h2 text-brown">السوق اليوم</h2>
            <p className="t-prose mt-3 text-brown-2">
              في 2025 أُعيد تنظيم السوق وافتُتح في صورته الجديدة: أكشاك مرتبة وممرات أوسع، والكتب
              هي الكتب نفسها. بقي السوق ما كان عليه: مكانًا يذهب إليه من يريد كتابًا بثمن معقول،
              أو نسخة يبحث عنها منذ سنوات.
            </p>
          </section>

          <section className="mt-10">
            <h2 className="t-h2 text-brown">وأزبكية على الإنترنت</h2>
            <p className="t-prose mt-3 text-brown-2">
              هذا الموقع يحمل اسم المكان نفسه، ويفعل الشيء ذاته على الإنترنت: يجمع كتبًا مستعملة
              يعرضها أصحابها والمكتبات في مصر، ويترك السعر لصاحب الكتاب، والمشتري يتواصل معه
              مباشرة. لا يمرّ المال من خلالنا، ولا نغيّر سعرًا.
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <Link href="/ar/browse" className={cx(pillBase, pillSize.md, pill.accent)}>
                تصفّح الكتب
              </Link>
              <Link href="/ar/sell" className={cx(pillBase, pillSize.md, pill.outline)}>
                اعرض كتابك
              </Link>
            </div>
          </section>
        </article>

        <aside className="lg:col-span-4 lg:col-start-9">
          <div className={cx(card, "p-5")}>
            <p className="t-label text-muted">الملف</p>
            <dl className="mt-3 divide-y divide-rule">
              {[
                { k: "المكان", v: "وسط القاهرة، بجوار محطة مترو العتبة" },
                { k: "أقرب محطة", v: "العتبة" },
                { k: "ما يُباع", v: "كتب مستعملة وقديمة ونادرة، ومجلات، ومراجع" },
                { k: "الأسعار", v: "تبدأ من أرقام صغيرة، وترتفع مع الندرة" },
                { k: "اللغة", v: "العربية في الغالب، وبعضها بالإنجليزية والفرنسية" },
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
        <h2 className="t-h2 text-brown">أسئلة شائعة</h2>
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

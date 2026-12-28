import type { Metadata } from "next";
import Link from "next/link";
import { BookIcon, CheckIcon, MessageIcon, ShieldIcon } from "@/components/icons";
import { cx, pageTitle, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";
import { allChannels } from "@/lib/site-contact";

export const metadata: Metadata = {
  title: { absolute: "عن أزبكية — أزبكية" },
  description:
    "أزبكية سوق للكتب المستعملة، مبني على فكرة أن الكتاب ينتقل بين القرّاء لا أن يقف على رف.",
  alternates: {
    canonical: "/about",
    languages: { ar: "/about", en: "/en/about", "x-default": "/about" },
  },
};

const RULES = [
  "عرض الكتاب مجاني، للأفراد والمكتبات.",
  "لا نأخذ عمولة عند البيع.",
  "السعر سعر صاحب الكتاب، ولا نغيّره.",
  "المشتري يتواصل مع صاحب الكتاب مباشرة لترتيب التسليم.",
  "التبادل أساسي عندنا: التبديل لا يحتاج مالًا.",
];

const STEPS = [
  {
    icon: <BookIcon size={18} />,
    title: "اعرض",
    body: "العنوان والحالة والسعر والصور. والمسودة تُحفظ أثناء الكتابة في هذا المتصفح.",
  },
  {
    icon: <MessageIcon size={18} />,
    title: "تواصل",
    body: "يصل إليك المشترون على واتساب أو Facebook، لا عبر سلة شراء.",
  },
  {
    icon: <ShieldIcon size={18} />,
    title: "التسليم",
    body: "تتفقان على المكان والسعر. ولا يمرّ أي مبلغ من خلالنا.",
  },
];

const QUESTIONS = [
  {
    q: "هل تأخذ أزبكية نسبة؟",
    a: "لا. العرض مجاني ولا عمولة على البيع، ومحدش بيدفع عشان كتابه يظهر. ولا حاجة على الموقع بتغيّر سعر أي كتاب.",
  },
  {
    q: "كيف أدفع ثمن الكتاب؟",
    a: "تتفق أنت وصاحب الكتاب مباشرة، غالبًا نقدًا عند التسليم. أزبكية لا تعالج المدفوعات.",
  },
  {
    q: "هل أستطيع التبادل بدل البيع؟",
    a: "نعم. اختر «للتبادل» أو «للبيع أو التبادل» عند العرض، ويستطيع المشتري اقتراح تبادل من صفحة الكتاب.",
  },
];

export default function ArabicAboutPage() {
  const channels = allChannels();

  return (
    <div className="mx-auto max-w-[860px] px-4 py-12 sm:px-6">
      <h1 className={pageTitle}>عن أزبكية</h1>
      <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-charcoal/85">
        أزبكية تحمل اسم الشارع الذي يبيع الكتب المستعملة في القاهرة منذ أكثر من قرن. بنينا النسخة
        الإلكترونية من ذلك الشارع: مكان يجد فيه الكتاب المنتهي قارئه التالي بدلًا من رف.
      </p>

      <section id="rules" className="mt-10 rounded-none bg-white p-6 border border-rule sm:p-8">
        <h2 className={sectionTitle}>كيف يعمل</h2>
        <ul className="mt-4 space-y-2.5">
          {RULES.map((rule) => (
            <li key={rule} className="flex items-start gap-2.5 text-[14px] text-charcoal/85">
              <CheckIcon size={16} className="mt-0.5 shrink-0 text-sage-ink" />
              {rule}
            </li>
          ))}
        </ul>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          {STEPS.map((step) => (
            <div key={step.title} className="rounded-none bg-oatmeal p-4">
              <span className="flex size-9 items-center justify-center rounded-none bg-cream-2 text-brown">
                {step.icon}
              </span>
              <p className="mt-2.5 text-[13.5px] font-semibold text-charcoal">{step.title}</p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-taupe">{step.body}</p>
            </div>
          ))}
        </div>

        <Link href="/sell" className={cx(pillBase, pillSize.md, pill.coral, "mt-6")}>
          اعرض كتابًا مجانًا
        </Link>
      </section>

      <section id="trust" className="mt-8 rounded-none bg-white p-6 border border-rule sm:p-8">
        <h2 className={sectionTitle}>الأمان والثقة</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-charcoal/85">
          كل عرض فيه رابط للإبلاغ. يراجع المشرفون الإبلاغات، ويمكنهم إخفاء العرض أثناء المراجعة.
          وشارة المكتبة الموثقة تخص مكتبات تحققنا منها، ولا تُباع.
        </p>
      </section>

      <section id="help" className="mt-8 rounded-none bg-white p-6 border border-rule sm:p-8">
        <h2 className={sectionTitle}>مركز المساعدة</h2>
        <dl className="mt-4 space-y-4">
          {QUESTIONS.map((item) => (
            <div key={item.q}>
              <dt className="text-[14px] font-semibold text-charcoal">{item.q}</dt>
              <dd className="mt-1 text-[13.5px] leading-relaxed text-taupe">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      {channels.length > 0 && (
        <section id="contact" className="mt-8 rounded-none bg-white p-6 border border-rule sm:p-8">
          <h2 className={sectionTitle}>تواصل معنا</h2>
          <p className="mt-2 text-[14px] leading-relaxed text-charcoal/85">
            أسئلة أو مشكلة أو عرض يحتاج نظرة ثانية:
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
          <p className="mt-2 text-[14px] leading-relaxed text-charcoal/85">بنجيب على مدار الساعة، طول أيام الأسبوع.</p>
        </section>
      )}

      <section id="terms" className="mt-8 rounded-none bg-white p-6 border border-rule sm:p-8">
        <h2 className={sectionTitle}>شروط الاستخدام</h2>
        <p className="mt-2 text-[13.5px] leading-relaxed text-taupe">
          يقرّ صاحب الكتاب بأنه يملك النسخة التي يعرضها، ويصف حالتها بصدق. ويتفق المشتري وصاحب
          الكتاب على السعر ومكان اللقاء والتسليم بينهما. أزبكية لوحة إعلانات وليست طرفًا في البيع،
          ولا تتولى الدفع أو الشحن أو الاسترداد.
        </p>
      </section>

      <section id="privacy" className="mt-8 rounded-none bg-white p-6 border border-rule sm:p-8">
        <h2 className={sectionTitle}>سياسة الخصوصية</h2>
        <p className="mt-2 text-[13.5px] leading-relaxed text-taupe">
          يظهر اسمك ومحافظتك وحيّك وبيانات التواصل التي تختار نشرها على عروضك. لا نبيع البيانات
          الشخصية. الإبلاغات يراها المشرفون فقط، ولا يُخبر صاحب الكتاب من أبلغ.
        </p>
        <p className="mt-2 text-[13.5px] leading-relaxed text-taupe">
          نستخدم كوكيز جوجل أناليتكس (Google Analytics) لمعرفة الصفحات الأكثر زيارة، ولا نبيع هذه
          البيانات.
        </p>
      </section>
    </div>
  );
}

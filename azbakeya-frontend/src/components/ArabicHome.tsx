// locale-links: ar — this is the Arabic home page and nothing else, so every path in it is bare.
import Link from "next/link";
import { ArrowRightIcon } from "@/components/icons";
import { CategoryTiles } from "@/components/CategoryTiles";
import { GetToTheMarket } from "@/components/GetToTheMarket";
import { SearchBar } from "@/components/SearchBar";
import { Shelf } from "@/components/Shelf";
import { Wordmark } from "@/components/Wordmark";
import type { BookListing } from "@/data/types";
import type { ApiGenre } from "@/lib/live";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";

const BAND_ITEMS = [
  { no: "01", title: "العرض مجاني", body: "لا رسوم عرض" },
  { no: "02", title: "بدون عمولة", body: "السعر لك" },
  { no: "03", title: "سعرك أنت", body: "المشتري يتواصل معك" },
];

/**
 * The Arabic home page. It is the English home page in Arabic: the same sections, the same
 * components, the same order, so a fix on one is a fix on both and the two cannot drift into two
 * implementations again.
 */
export function ArabicHome({
  books,
  total,
  exchanges,
  genres,
  genreCounts,
}: {
  books: BookListing[];
  total: number;
  exchanges: BookListing[];
  genres: ApiGenre[];
  genreCounts?: Map<number, number>;
}) {
  const last = String(books.length).padStart(3, "0");

  return (
    <>
      <div className="shell">
        <section className="section phone-hero grid-12 border-b border-rule-2">
          <div className="lg:col-span-7 lg:border-e lg:border-rule lg:pe-12">
            <p className="t-label text-muted">كتب مستعملة يعرضها أصحابها والمكتبات في القاهرة.</p>
            <h1 className="t-display mt-4 text-brown">
              كتاب أنهيته،
              <br />
              <em className="font-normal">يبدأ به غيرك.</em>
            </h1>
            <div className="mt-5 h-px w-full bg-rule-2" />
            <p className="t-prose mt-5 max-w-[430px] text-brown-2">
              ابحث عمّا تريد، أو اعرض ما انتهيت منه. السعر سعر صاحب الكتاب، والمشتري يتواصل معه مباشرة.
            </p>
            <div className="mt-5 max-w-[540px]">
              <SearchBar label="ابحث في الأرشيف" />
            </div>
            <div className="mt-6 flex flex-wrap gap-2.5">
              <Link href="/browse" className={cx(pillBase, pillSize.md, pill.accent)}>
                تصفّح الكتب
              </Link>
              <Link href="/sell" className={cx(pillBase, pillSize.md, pill.outline)}>
                اعرض كتابك
              </Link>
            </div>
            <p className="t-label mt-5 text-[11px] text-muted">
              {total} كتابًا معروضًا · القاهرة · العرض مجاني
            </p>
          </div>

          <div className="hidden flex-col justify-center pt-8 sm:flex lg:col-span-5 lg:pt-0 lg:ps-12">
            <div className="border border-brown bg-cream-2 p-2">
              <div className="border border-rule-2 px-4 pt-5 pb-3.5 text-center">
                <Wordmark size="plate" className="mx-auto" label="أزبكية" />
                <p className="t-label mt-3 text-muted">أزبكية</p>
                <p className="mt-3 font-arabic-ui text-[13px] text-brown-2">
                  سوق مصر للكتب المستعملة، يحفظها من قرأها.
                </p>
                <div className="t-label mt-3.5 flex justify-between border-t border-rule pt-2.5 text-[8.5px] text-muted">
                  <span>القاهرة</span>
                  <span>العرض مجاني</span>
                  <span>بدون عمولة</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div className="shell">
        <CategoryTiles
          locale="ar"
          genres={genres}
          counts={genreCounts}
          total={total}
          ariaLabel="تصفّح حسب التصنيف"
          allLabel="كل التصنيفات"
          moreTemplate="و{n} غيرها"
          nameLang="ar"
        />
      </div>

      <div className="shell">
        <section className="section phone-section">
          <div className="section-head">
            <h2 className="t-h2 text-brown">أُضيف حديثاً</h2>
            <p className="t-label text-muted">
              الفهرس من 01 إلى {last} من {total} · الأحدث أولاً
            </p>
          </div>

          {books.length === 0 ? (
            <div className="border-t border-brown py-8">
              <p className="t-h3 text-brown">لم تُعرض كتب بعد.</p>
              <p className="t-prose mt-2 text-brown-2">
                الكاتالوج فارغ. اعرض كتاباً وسيظهر هنا وفي «تصفّح» فوراً.
              </p>
              <Link
                href="/sell"
                className="t-label mt-4 inline-flex h-11 items-center gap-2.5 border border-brown px-5 text-brown transition-colors duration-[140ms] hover:bg-brown hover:text-cream-2"
              >
                اعرض كتاباً
                <ArrowRightIcon size={14} />
              </Link>
            </div>
          ) : (
            <Shelf
              books={books}
                  label="كتب أُضيفت حديثاً"
              note="اسحب الرف، أو استخدم مفاتيح الأسهم"
              arrowPrev="الكتب السابقة"
              arrowNext="كتب أخرى"
              swapWord="تبادل"
              currency="ج.م"
              rtl
              captionOf="من"
              captionSwap="تبادل"
              captionCurrency="ج.م"
            />
          )}

          <div className="mt-7 flex items-center justify-between gap-3 border border-rule-2 bg-cream-2 px-3.5 py-3 sm:hidden">
            <Wordmark size="band" label="أزبكية" />
            <p className="text-right text-[9px] leading-[1.7] tracking-[0.16em] text-muted">
              القاهرة
              <br />
              العرض مجاني · بدون عمولة
            </p>
          </div>
        </section>

        {exchanges.length > 0 && (
          <section className="section phone-section">
            <div className="section-head">
              <h2 className="t-h2 text-brown">متاح للتبادل</h2>
              <p className="t-label text-muted">تبادل، بدون سعر · {exchanges.length} كتاباً</p>
            </div>
            <Shelf
              books={exchanges}
                  label="كتب متاحة للتبادل"
              note="تبادل، بدون سعر. اسحب الرف أو استخدم مفاتيح الأسهم"
              arrowPrev="الكتب السابقة"
              arrowNext="كتب أخرى"
              swapWord="تبادل"
              currency="ج.م"
              rtl
              captionOf="من"
              captionSwap="تبادل"
              captionCurrency="ج.م"
            />
          </section>
        )}

        <section className="section phone-section">
          <div className="section-head">
            <h2 className="t-h2 text-brown">المكتبات على أزبكية</h2>
            <Link
              href="/register?type=bookstore"
              className="t-label inline-flex h-11 items-center border border-brown px-4 text-brown transition-colors duration-[140ms] hover:bg-brown hover:text-cream-2"
            >
              اعرض مكتبتك
            </Link>
          </div>
          <div className="border-t border-brown pt-6">
            <p className="t-prose max-w-[560px] text-brown-2">
              تعرض المكتبات كتبها كما يعرضها القرّاء: مجاناً، وبدون عمولة، وكل سعر تحدده المكتبة.
              وتعرض صفحة المكتبة فروعها وكاتالوجها.
            </p>
            <Link
              href="/register?type=bookstore"
              className="t-label mt-4 inline-flex h-11 items-center gap-2.5 border border-brown px-5 text-brown transition-colors duration-[140ms] hover:bg-brown hover:text-cream-2"
            >
              افتح حساب مكتبة
              <ArrowRightIcon size={14} />
            </Link>
          </div>
        </section>

        {/* The place the site is named after: how to get to the market itself. */}
        <GetToTheMarket locale="ar" />
      </div>

      <section className="bg-brown text-cream">
        <div className="shell grid gap-8 py-12 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-12">
          <div>
            <h2 className="t-h2 text-cream">لديك كتب لن تقرأها مرة أخرى؟</h2>
            <p className="t-prose mt-3 max-w-[400px] text-[#d9c9b4]">
              امنحها بيتاً جديداً. عرض كتبك على أزبكية مجاني، والسعر دائماً بيدك.
            </p>
            <Link
              href="/sell"
              className="t-label mt-4 inline-flex h-11 items-center gap-2.5 bg-cream px-5 text-brown transition-colors duration-[140ms] ease-out hover:bg-cream-2"
            >
              اعرض كتاباً مجاناً
              <ArrowRightIcon size={14} />
            </Link>
          </div>
          <div className="grid gap-5 sm:grid-cols-3">
            {BAND_ITEMS.map((item) => (
              <div key={item.no} className="border-s border-[#4a3524] ps-3.5">
                <i className="t-label block not-italic text-[#bfae99]">{item.no}</i>
                <b className="t-h3 mt-1.5 block text-cream">{item.title}</b>
                <span className="t-label block text-[#bfae99]">{item.body}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}

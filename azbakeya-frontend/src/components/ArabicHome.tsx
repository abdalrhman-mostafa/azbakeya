import { BookCover } from "@/components/BookCover";
import type { BookListing } from "@/data/types";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";

/**
 * The Arabic home page body. It is rendered by /ar and by the type preview, so the two can never
 * drift: the preview is the same page, unindexed, while the routing settles.
 */
export function ArabicHome({ books, total }: { books: BookListing[]; total: number }) {
  return (
    <div lang="ar" dir="rtl" className="pb-16">
      <div className="shell pt-10">
        <p className="t-label text-muted">سوق الكتب المستعملة في القاهرة، على الإنترنت</p>
        <h1 className="t-display mt-4 text-brown">
          أعطِ الكتب
          <br />
          <em className="font-normal">حياة ثانية.</em>
        </h1>
        <div className="mt-5 h-px w-full bg-rule-2" />
        <p className="t-prose mt-5 max-w-[430px] text-brown-2">
          اكتشف كتبًا مستعملة، واعثر على ما لم تكن تبحث عنه، وامنح كتبك القديمة بيتًا جديدًا.
        </p>
        <div className="mt-6 flex flex-wrap gap-2.5">
          <a href="/browse" className={cx(pillBase, pillSize.md, pill.accent)}>
            تصفّح الكتب
          </a>
          <a href="/sell" className={cx(pillBase, pillSize.md, pill.outline)}>
            اعرض كتابًا
          </a>
        </div>
        <p className="t-label mt-5 text-[11px] text-muted">
          {total} كتابًا معروضًا · القاهرة · الإدراج مجانًا
        </p>
      </div>

      <section className="shell mt-12">
        <h2 className="font-display text-[26px] font-semibold text-brown">أُضيف حديثًا</h2>
        <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {books.map((book) => (
            <li key={book.id} className="border border-rule bg-white p-3">
              <BookCover
                tone={book.plateTone}
                title={book.title}
                titleAr={book.titleAr}
                author={book.author}
                authorAr={book.authorAr}
                coverUrl={book.coverUrl}
                isbn={book.isbn}
                size="sm"
              />
              <p className="mt-3 line-clamp-2 text-[13px] font-semibold text-brown">{book.title}</p>
              <p className="mt-1 text-[12px] text-brown-2">{book.author}</p>
              <p className="mt-2 text-[12.5px] text-brown tabular-nums">
                {book.priceAsEntered} ج.م
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className="shell mt-14 border-t border-rule-2 pt-8">
        <h2 className="font-display text-[22px] font-semibold text-brown">لماذا أزبكية</h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-3">
          {[
            ["الإدراج مجاني", "لا رسوم على الإدراج، للأفراد والمكتبات."],
            ["بلا عمولة", "أزبكية لا تأخذ شيئًا من ثمن الكتاب."],
            ["سعرك أنت", "المشتري يتواصل معك مباشرة، والسعر سعرك."],
          ].map(([title, body]) => (
            <li key={title} className="border border-rule bg-white p-4">
              <p className="text-[13.5px] font-semibold text-brown">{title}</p>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-brown-2">{body}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

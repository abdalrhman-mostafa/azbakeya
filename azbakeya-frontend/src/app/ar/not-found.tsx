import type { Metadata } from "next";
import Link from "next/link";
import { BookmarkIcon } from "@/components/icons";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";

// The deck's 404 line, split at its own full stop: nothing here is written for this page.
export const metadata: Metadata = {
  title: { absolute: "هذه الصفحة غير موجودة — أزبكية" },
  description: "ربما تغيّر الرابط أو لم يعد الكتاب معروضًا.",
};

export default function ArabicNotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-24 text-center">
      <span className="flex size-14 items-center justify-center rounded-none bg-coral/12">
        <BookmarkIcon size={26} className="text-coral" />
      </span>
      <h1 className="t-display-xl mt-6 text-brown">هذه الصفحة غير موجودة.</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-taupe">
        ربما تغيّر الرابط أو لم يعد الكتاب معروضًا.
      </p>
      <Link href="/ar/browse" className={cx(pillBase, pillSize.lg, pill.lavender, "mt-6")}>
        تصفّح الكتب
      </Link>
    </div>
  );
}

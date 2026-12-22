import type { Metadata } from "next";
import { FavoritesClient } from "@/components/FavoritesClient";
import { liveFavoriteBooks } from "@/lib/live";
import { pageTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: { absolute: "محفوظاتي — أزبكية" },
  description: "الكتب التي حفظتها لوقت لاحق.",
  alternates: {
    canonical: "/ar/favorites",
    languages: { ar: "/ar/favorites", en: "/favorites", "x-default": "/ar/favorites" },
  },
};

export default async function ArabicFavoritesPage() {
  const books = await liveFavoriteBooks();

  return (
    <div className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>محفوظاتي</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        تحتفظ هذه القائمة بالنسخ التي حفظتها، بسعرها ومكانها. تواصل مع صاحب الكتاب حين تجهز.
      </p>
      <div className="mt-6">
        <FavoritesClient books={books} />
      </div>
    </div>
  );
}

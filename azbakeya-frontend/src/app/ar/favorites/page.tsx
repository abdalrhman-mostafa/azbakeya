import type { Metadata } from "next";
import { FavoritesClient } from "@/components/FavoritesClient";
import { liveFavoriteBooks } from "@/lib/live";
import { liveLocations } from "@/lib/live-locations";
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
  const [books, locations] = await Promise.all([liveFavoriteBooks(), liveLocations()]);
  // The listing data carries the English place name; the Arabic one is in the reference beside it.
  const placeNames = new Map<string, string>();
  for (const place of [...locations.governorates, ...locations.districts]) {
    if (place.nameAr) placeNames.set(place.name, place.nameAr);
  }

  return (
    <div className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <h1 className={pageTitle}>محفوظاتي</h1>
      <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-taupe">
        تحتفظ هذه القائمة بالنسخ التي حفظتها، بسعرها ومكانها. تواصل مع صاحب الكتاب حين تجهز.
      </p>
      <div className="mt-6">
        <FavoritesClient books={books} placeNames={placeNames} />
      </div>
    </div>
  );
}

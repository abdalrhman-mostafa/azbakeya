import type { Metadata } from "next";
import { ArabicHome } from "@/components/ArabicHome";
import { liveGenreCounts, liveGenres, liveListings } from "@/lib/live";
import { arabicPlaceNames } from "@/lib/live-locations";
import { languageAlternates } from "@/lib/seo";

export const metadata: Metadata = {
  title: { absolute: "أزبكية — سوق الكتب المستعملة في القاهرة" },
  description:
    "أزبكية سوق الكتب المستعملة في مصر. اكتشف كتبًا مستعملة، وتواصل مع البائع مباشرة، واعرض كتبك مجانًا.",
  alternates: {
    canonical: "/",
    languages: languageAlternates("/"),
  },
};

export default async function ArabicHomePage() {
  // The same two fetches the English home makes: the newest twelve, then the exchanges the second
  // shelf needs. One fetch would leave that shelf empty.
  const [live, exchange, genres, genreCounts, places] = await Promise.all([
    liveListings("pageSize=12&sort=newest"),
    liveListings("pageSize=8&listingType=EXCHANGE"),
    liveGenres(),
    liveGenreCounts(),
    arabicPlaceNames(),
  ]);
  return (
    <>
      <ArabicHome
        books={live.listings}
        total={live.total}
        exchanges={exchange.listings}
        genres={genres}
        genreCounts={genreCounts}
        placeNames={places.names}
      />
    </>
  );
}

import type { Metadata } from "next";
import { ArabicHome } from "@/components/ArabicHome";
import { liveGenreCounts, liveGenres, liveListings } from "@/lib/live";

/**
 * The type preview, kept alive now that /ar is the real Arabic page: the same body, unindexed, and
 * it costs nothing while the Arabic interface is still being written.
 */
export const metadata: Metadata = {
  title: "معاينة عربية",
  robots: { index: false, follow: false },
};

export default async function ArabicPreviewPage() {
  const [live, exchange, genres, genreCounts] = await Promise.all([
    liveListings("pageSize=6&sort=newest"),
    liveListings("pageSize=8&listingType=EXCHANGE"),
    liveGenres(),
    liveGenreCounts(),
  ]);
  return (
    <ArabicHome
      books={live.listings}
      total={live.total}
      exchanges={exchange.listings}
      genres={genres}
      genreCounts={genreCounts}
    />
  );
}

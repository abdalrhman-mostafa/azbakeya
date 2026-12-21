import type { Metadata } from "next";
import { ArabicHome } from "@/components/ArabicHome";
import { liveListings } from "@/lib/live";

export const metadata: Metadata = {
  title: { absolute: "أزبكية — سوق الكتب المستعملة في القاهرة" },
  description:
    "أزبكية سوق الكتب المستعملة في مصر. اكتشف كتبًا مستعملة، وتواصل مع البائع مباشرة، واعرض كتبك مجانًا.",
  alternates: {
    canonical: "/ar",
    languages: { ar: "/ar", en: "/", "x-default": "/ar" },
  },
};

export default async function ArabicHomePage() {
  const live = await liveListings("pageSize=12&sort=newest");
  return (
    <>
      <ArabicHome books={live.listings} total={live.total} />
    </>
  );
}

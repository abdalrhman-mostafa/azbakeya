import type { Metadata } from "next";
import { ArabicHome } from "@/components/ArabicHome";
import { JsonLd } from "@/components/JsonLd";
import { liveListings } from "@/lib/live";
import { buildAlternates, buildOgLocale, buildWebSiteJsonLd } from "@/lib/seo";

export const metadata: Metadata = {
  title: { absolute: "أزبكية — سوق الكتب المستعملة في القاهرة" },
  description:
    "أزبكية سوق الكتب المستعملة في مصر. اكتشف كتبًا مستعملة، وتواصل مع البائع مباشرة، واعرض كتبك مجانًا.",
  alternates: buildAlternates("/ar", "/", "/ar"),
  openGraph: {
    title: "أزبكية — سوق الكتب المستعملة في القاهرة",
    description:
      "أزبكية سوق الكتب المستعملة في مصر. اكتشف كتبًا مستعملة، وتواصل مع البائع مباشرة، واعرض كتبك مجانًا.",
    type: "website",
    url: "/ar",
    ...buildOgLocale("ar"),
  },
  twitter: {
    card: "summary_large_image",
    title: "أزبكية — سوق الكتب المستعملة في القاهرة",
    description:
      "أزبكية سوق الكتب المستعملة في مصر. اكتشف كتبًا مستعملة، وتواصل مع البائع مباشرة، واعرض كتبك مجانًا.",
  },
};

export default async function ArabicHomePage() {
  const live = await liveListings("pageSize=12&sort=newest");
  return (
    <>
      <JsonLd data={buildWebSiteJsonLd("ar")} />
      <ArabicHome books={live.listings} total={live.total} />
    </>
  );
}

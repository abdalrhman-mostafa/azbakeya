import { absolute } from "@/lib/seo";
import { languageAlternates } from "@/lib/seo";

/**
 * The hreflang links, written into the head by hand.
 *
 * `alternates.languages` in a page's metadata object is the documented way to say this, and it is
 * still there, but the rendered head has no hreflang link in it at all - the canonical from the same
 * object comes out, the languages do not. Rather than guess at which version drops them, the links
 * are rendered here and React hoists them into the head, which is the same place they belong. A
 * crawler that reads the sitemap already knows the pairs; this is what makes the page say it too.
 */
export function Alternates({ path }: { path: string }) {
  const languages = languageAlternates(path);
  return (
    <>
      <link rel="alternate" hrefLang="ar" href={absolute(languages.ar)} />
      <link rel="alternate" hrefLang="en" href={absolute(languages.en)} />
      <link rel="alternate" hrefLang="x-default" href={absolute(languages["x-default"])} />
    </>
  );
}

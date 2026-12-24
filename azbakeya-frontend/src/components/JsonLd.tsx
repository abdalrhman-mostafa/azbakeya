/**
 * Structured data, in one component so every page writes it the same way.
 *
 * The JSON is escaped before it reaches the document: a title with a "<" in it would otherwise end
 * the script element and put the rest of the string into the page as markup.
 */
export function JsonLd({ data }: { data: object | object[] }) {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}

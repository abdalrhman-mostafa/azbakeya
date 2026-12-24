export function JsonLd({ data }: { data: Record<string, unknown> | null | undefined }) {
  if (!data) return null;
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return (
    <script
      type="application/ld+json"
      // Safe: serialized JSON with '<' escaped to prevent closing the script tag.
      dangerouslySetInnerHTML={{ __html: json }}
    />
  );
}

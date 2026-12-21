import { permanentRedirect } from "next/navigation";

/**
 * English lives on the bare paths, so /en and everything under it is a permanent redirect to the
 * path without the prefix. The query string comes along, so a shared /en/browse?q=... still lands
 * on the same results.
 */
export default async function EnglishPrefixRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ path }, query] = await Promise.all([params, searchParams]);
  const target = path?.length ? `/${path.join("/")}` : "/";
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) value.forEach((v) => qs.append(key, v));
    else if (value !== undefined) qs.append(key, value);
  }
  const search = qs.toString();
  permanentRedirect(search ? `${target}?${search}` : target);
}

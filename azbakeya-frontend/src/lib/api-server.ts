import { cookies } from "next/headers";
import { API_ORIGIN } from "@/lib/api";

/**
 * Server-side GET that forwards the visitor's cookies, so a signed-in page can read that user's own
 * data. Client components do not need this: the browser sends the cookie itself.
 */
export async function apiGetServer<T>(path: string): Promise<T | null> {
  const cookieHeader = (await cookies()).toString();

  try {
    const response = await fetch(`${API_ORIGIN}${path}`, {
      headers: { cookie: cookieHeader, Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

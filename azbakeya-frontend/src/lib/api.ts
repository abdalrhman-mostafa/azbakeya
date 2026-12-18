/**
 * The only place the frontend talks to the Azbakeya API.
 *
 * Server components call `apiGet` with an absolute origin. Client components call
 * `apiMutate`, which adds the double-submit CSRF header the API requires and lets the
 * browser attach the HttpOnly session cookie.
 */

export const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:8080";

/**
 * In the browser, requests go to the same origin and Next rewrites /api/* to the API, so the
 * session cookie is same-site and gets sent. On the server there is no rewrite to rely on.
 */
function base(): string {
  return typeof window === "undefined" ? API_ORIGIN : "";
}

export class ApiError extends Error {
  readonly status: number;
  readonly fieldErrors: Record<string, string[]>;

  constructor(status: number, message: string, fieldErrors: Record<string, string[]> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

/** Reads the readable CSRF cookie the API sets on GET /api/auth/csrf. */
export function csrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/(?:^|;\s*)azb_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

async function ensureCsrf(): Promise<string> {
  const existing = csrfToken();
  if (existing) return existing;

  const response = await fetch(`${base()}/api/auth/csrf`, { credentials: "include" });
  if (!response.ok) throw new ApiError(response.status, "Could not start a secure session.");
  const body = (await response.json()) as { csrfToken: string };
  return body.csrfToken;
}

function problemMessage(status: number, body: unknown): { message: string; fields: Record<string, string[]> } {
  const problem = body as { detail?: string; title?: string; errors?: Record<string, string[]> } | null;
  const fields = problem?.errors ?? {};
  const firstFieldMessage = Object.values(fields)[0]?.[0];
  return {
    message: firstFieldMessage ?? problem?.detail ?? problem?.title ?? `Request failed (${status}).`,
    fields,
  };
}

export async function apiGet<T>(path: string, init?: RequestInit): Promise<T | null> {
  try {
    const response = await fetch(`${base()}${path}`, {
      ...init,
      cache: "no-store",
      headers: { Accept: "application/json", ...(init?.headers ?? {}) },
    });
    if (response.status === 404 || response.status === 204) return null;
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    // The API being unreachable is a page state, not a crash: callers show an empty result.
    return null;
  }
}

export async function apiMutate<T>(
  path: string,
  method: "POST" | "PATCH" | "PUT" | "DELETE",
  body?: unknown,
): Promise<T> {
  const token = await ensureCsrf();
  const response = await fetch(`${base()}${path}`, {
    method,
    credentials: "include",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-CSRF-Token": token,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  const parsed = text ? JSON.parse(text) : null;

  if (!response.ok) {
    const { message, fields } = problemMessage(response.status, parsed);
    throw new ApiError(response.status, message, fields);
  }

  return parsed as T;
}

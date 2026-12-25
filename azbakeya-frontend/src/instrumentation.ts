import * as Sentry from "@sentry/nextjs";

/** The server and edge halves of the same setup: errors from route handlers and server components. */
export async function register() {
  const runtime = process.env.NEXT_RUNTIME;
  if (runtime !== "nodejs" && runtime !== "edge") return;

  Sentry.init({
    dsn:
      process.env.SENTRY_DSN ??
      "https://c70bed3894f5a1759c08a5190df4c71f@o4512663496163328.ingest.de.sentry.io/4512663515037776",
    environment: process.env.NODE_ENV,
    tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
  });
}

export const onRequestError = Sentry.captureRequestError;

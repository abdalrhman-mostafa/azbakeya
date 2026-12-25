import * as Sentry from "@sentry/nextjs";

/**
 * Errors in the browser reach Sentry, and nothing else does: no default PII, no session replay and
 * no request bodies. The DSN is the project's write-only ingestion address, and
 * `NEXT_PUBLIC_SENTRY_DSN` overrides it so a fork sends its own events or none.
 */
Sentry.init({
  dsn:
    process.env.NEXT_PUBLIC_SENTRY_DSN ??
    "https://c70bed3894f5a1759c08a5190df4c71f@o4512663496163328.ingest.de.sentry.io/4512663515037776",
  environment: process.env.NODE_ENV,
  // PII is off by default in this SDK, so no default PII option is set here.
  // Every trace locally so one can be seen while wiring this up; one in ten in production, which
  // is the starting point rather than a rate this project measured.
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;

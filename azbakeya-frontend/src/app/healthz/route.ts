/**
 * Liveness for the container healthcheck and for anything watching the site.
 *
 * It answers without touching the API: this says "the Next server is serving", which is what a
 * restart policy can act on. Whether the API is up is the API's own /health, checked by its own
 * container and by Caddy's routing.
 */
export function GET() {
  return Response.json({ status: "ok" });
}

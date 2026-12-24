import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";

const serverErrors = new Counter("server_errors_5xx");
const sentMessages = new Counter("sent_messages");
const API = __ENV.API_URL || "http://azb-b6-api:8080";
const BUYER_COOKIE = __ENV.BUYER_COOKIE;
const TARGET_LISTING = __ENV.TARGET_LISTING || "00000000-0000-0000-0002-000000000001";

export const options = {
  vus: 5,
  iterations: 20,
  thresholds: {
    http_req_failed: ["rate==0"],
    server_errors_5xx: ["count==0"],
  },
};

export default function () {
  const jar = http.cookieJar();
  jar.set(API, "azb_session", BUYER_COOKIE);
  const csrfRes = http.get(`${API}/api/auth/csrf`);
  const csrf = csrfRes.json("csrfToken");

  const conv = http.post(
    `${API}/api/chat/conversations`,
    JSON.stringify({ listingId: TARGET_LISTING }),
    { headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf } },
  );
  if (conv.status >= 500) serverErrors.add(1);
  check(conv, { "conversation 200/201": (r) => r.status === 200 || r.status === 201 });
  const cid = conv.json("conversationId");

  const click = http.post(
    `${API}/api/listings/${TARGET_LISTING}/contact-click`,
    JSON.stringify({ channel: "WHATSAPP" }),
    { headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf } },
  );
  if (click.status >= 500) serverErrors.add(1);
  check(click, { "contact click 204": (r) => r.status === 204 });

  const msg = http.post(
    `${API}/api/chat/conversations/${cid}/messages`,
    JSON.stringify({ body: `K6 burst msg ${__VU}-${__ITER}` }),
    { headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf } },
  );
  if (msg.status >= 500) serverErrors.add(1);
  if (check(msg, { "message 201": (r) => r.status === 201 })) {
    sentMessages.add(1);
  }
}

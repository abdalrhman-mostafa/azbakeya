import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";

const serverErrors = new Counter("server_errors_5xx");
const API = __ENV.API_URL || "http://azb-b6-api:8080";
const WEB = __ENV.WEB_URL || "http://azb-b6-web:3000";

export const options = {
  vus: 15,
  duration: "20s",
  thresholds: {
    http_req_duration: ["p(95)<500", "p(99)<1000"],
    http_req_failed: ["rate<0.001"],
    server_errors_5xx: ["count==0"],
  },
};

function listingId(n) {
  return `00000000-0000-0000-0002-${String(n).padStart(12, "0")}`;
}

export default function () {
  const id = listingId((__ITER % 500) + 1);
  const apiRes = http.get(`${API}/api/listings/${id}`);
  if (apiRes.status >= 500) serverErrors.add(1);
  check(apiRes, { "api listing 200": (r) => r.status === 200 });

  const ssrRes = http.get(`${WEB}/books/${id}`);
  if (ssrRes.status >= 500) serverErrors.add(1);
  check(ssrRes, { "ssr book page 200": (r) => r.status === 200 });
}

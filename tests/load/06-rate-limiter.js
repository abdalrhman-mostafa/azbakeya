import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";

const serverErrors = new Counter("server_errors_5xx");
const rateLimited = new Counter("rate_limited_429");
const API = __ENV.API_URL || "http://azb-b6-api:8080";

export const options = {
  vus: 1,
  iterations: 20,
  thresholds: {
    server_errors_5xx: ["count==0"],
    rate_limited_429: ["count>=1"],
  },
};

export default function () {
  const res = http.post(
    `${API}/api/auth/login`,
    JSON.stringify({ email: "ratelimit-nonexistent@example.com", password: "WrongPassword1!" }),
    { headers: { "Content-Type": "application/json" } },
  );
  if (res.status >= 500) serverErrors.add(1);
  if (res.status === 429) {
    rateLimited.add(1);
    check(res, {
      "429 has Retry-After": (r) => Boolean(r.headers["Retry-After"] || r.headers["retry-after"]),
    });
  } else {
    check(res, { "non-429 is 401": (r) => r.status === 401 });
  }

  // Verify public read endpoints stay unaffected (200) while auth is rate-limited.
  const pub = http.get(`${API}/api/genres`);
  if (pub.status >= 500) serverErrors.add(1);
  check(pub, { "public /api/genres stays 200": (r) => r.status === 200 });
}

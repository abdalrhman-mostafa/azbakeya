import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";

const serverErrors = new Counter("server_errors_5xx_non_503");
const API = __ENV.API_URL || "http://azb-b6-api:8080";

// Ramps past MaxPoolSize=20 (45 VUs) to verify pool saturation never causes unhandled 500s.
export const options = {
  stages: [
    { duration: "5s", target: 45 },
    { duration: "10s", target: 45 },
    { duration: "5s", target: 0 },
  ],
  thresholds: {
    server_errors_5xx_non_503: ["count==0"],
  },
};

export default function () {
  const res = http.get(`${API}/api/listings?page=1&pageSize=20&q=${encodeURIComponent("ثلاثية")}`);
  if (res.status >= 500 && res.status !== 503) {
    serverErrors.add(1);
  }
  check(res, {
    "status is 200, 429, or 503 (never 500)": (r) =>
      r.status === 200 || r.status === 429 || r.status === 503,
  });
}

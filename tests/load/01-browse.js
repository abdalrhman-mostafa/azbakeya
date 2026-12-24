import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";

const serverErrors = new Counter("server_errors_5xx");
const BASE = __ENV.API_URL || "http://azb-b6-api:8080";

export const options = {
  vus: 15,
  duration: "20s",
  thresholds: {
    http_req_duration: ["p(95)<500", "p(99)<1000"],
    http_req_failed: ["rate<0.001"],
    server_errors_5xx: ["count==0"],
  },
};

const QUERIES = [
  "/api/listings?page=1&pageSize=20&sort=newest",
  "/api/listings?page=1&pageSize=20&governorateId=1&genreId=1",
  "/api/listings?page=1&pageSize=20&q=" + encodeURIComponent("نجيب"),
  "/api/listings?page=1&pageSize=20&sort=price_asc&minPrice=50&maxPrice=300",
  "/api/listings?page=2&pageSize=20&condition=GOOD",
];

export default function () {
  const url = `${BASE}${QUERIES[__ITER % QUERIES.length]}`;
  const res = http.get(url);
  if (res.status >= 500) serverErrors.add(1);
  check(res, {
    "status 200": (r) => r.status === 200,
    "has items": (r) => {
      try { return Array.isArray(r.json("items")); } catch { return false; }
    },
  });
}

import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";

const serverErrors = new Counter("server_errors_5xx");
const publishedCount = new Counter("published_listings");
const API = __ENV.API_URL || "http://azb-b6-api:8080";
const SESSION_COOKIE = __ENV.SESSION_COOKIE;
const DISTRICT_ID = Number(__ENV.DISTRICT_ID || 1);

export const options = {
  vus: 20,
  iterations: 60,
  thresholds: {
    http_req_failed: ["rate==0"],
    server_errors_5xx: ["count==0"],
  },
};

export default function () {
  const jar = http.cookieJar();
  jar.set(API, "azb_session", SESSION_COOKIE);
  const csrfRes = http.get(`${API}/api/auth/csrf`);
  const csrf = csrfRes.json("csrfToken");
  const title = `K6 Concurrent Book ${__VU}-${__ITER}`;

  const create = http.post(
    `${API}/api/listings`,
    JSON.stringify({
      title,
      authorText: "K6 Author",
      language: "ar",
      genreId: 1,
      governorateId: 1,
      districtId: DISTRICT_ID,
      listingType: "SALE",
      condition: "GOOD",
      priceEgp: 110,
      quantity: 1,
      sourceMethod: "PHOTO_MANUAL",
    }),
    { headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf } },
  );
  if (create.status >= 500) serverErrors.add(1);
  check(create, { "created 201": (r) => r.status === 201 });

  const id = create.json("listing.id");
  const pub = http.post(
    `${API}/api/listings/${id}/status`,
    JSON.stringify({ status: "ACTIVE" }),
    { headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf } },
  );
  if (pub.status >= 500) serverErrors.add(1);
  if (check(pub, { "published 200": (r) => r.status === 200 })) {
    publishedCount.add(1);
  }
}

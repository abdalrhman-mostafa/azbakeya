// What the page shows for each order, against what the API returns for the same order.
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://127.0.0.1:3007";
const API = process.env.API ?? "http://127.0.0.1:5083";
const SORTS = [
  ["recent", "newest"],
  ["recent-asc", "oldest"],
  ["price-asc", "price_asc"],
  ["price-desc", "price_desc"],
  ["pages-asc", "pages_asc"],
  ["pages-desc", "pages_desc"],
  ["published-desc", "published_desc"],
  ["published-asc", "published_asc"],
];

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: "ar-EG" });

for (const [sort, apiSort] of SORTS) {
  await page.goto(`${BASE}/browse?sort=${sort}`, { waitUntil: "networkidle", timeout: 60000 });
  const label = (await page.locator('button[aria-label^="الترتيب"]').innerText()).trim();
  const rows = await page
    .locator('a[href*="/books/"]')
    .evaluateAll((nodes) => nodes.map((n) => (n.textContent ?? "").trim()));
  const api = await (await fetch(`${API}/api/listings?sort=${apiSort}&pageSize=8`)).json();
  const expected = api.items.map((item) => item.title);
  // A row carries the title, the author, the place and the price in one link; the title is what
  // tells us which book the row is, so match each row against the known titles.
  const shown = rows
    .map((row) => expected.find((title) => row.includes(title)))
    .filter(Boolean)
    .slice(0, 4);
  console.log(
    JSON.stringify({
      sort,
      apiSort,
      button: label,
      page: shown,
      api: expected,
      agree: JSON.stringify(shown) === JSON.stringify(expected),
    }),
  );
}

await browser.close();

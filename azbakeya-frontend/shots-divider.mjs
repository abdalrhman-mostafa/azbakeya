// The line between the complete listings and the thin ones, at the phone and the desk.
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://127.0.0.1:3008";

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

for (const [width, height, tag] of [[390, 1000, "p390"], [1440, 1000, "d1440"]]) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, locale: "ar-EG" });
  const page = await context.newPage();
  for (const [sort, name] of [["price-asc", "price"], ["published-desc", "published"]]) {
    await page.goto(`${BASE}/browse?sort=${sort}`, { waitUntil: "networkidle", timeout: 60000 });
    const line = page.getByText("كتب ببيانات أقل", { exact: true });
    const visible = await line.count();
    if (!visible) {
      console.log(JSON.stringify({ tag, sort, divider: "MISSING" }));
      continue;
    }
    await line.first().evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(250);
    const box = await line.first().boundingBox();
    await page.screenshot({
      path: `/downloads/divider-${tag}-${name}.png`,
      clip: { x: 0, y: Math.max(0, box.y - 200), width, height: 400 },
    });
    // Which listings sit above and below it, so the picture can be read against the rule.
    const titles = await page.locator('a[href*="/books/"]').evaluateAll((nodes) =>
      nodes.map((n) => (n.textContent ?? "").trim()).filter(Boolean),
    );
    console.log(JSON.stringify({ tag, sort, divider: (await line.first().innerText()).trim(), rows: titles.length }));
  }
  await context.close();
}

// A page with nothing but complete listings must show no line at all.
const context = await browser.newContext({ viewport: { width: 390, height: 900 }, locale: "ar-EG" });
const page = await context.newPage();
await page.goto(`${BASE}/browse?q=كامل`, { waitUntil: "networkidle", timeout: 60000 });
const count = await page.getByText("كتب ببيانات أقل", { exact: true }).count();
console.log(JSON.stringify({ filter: "q=كامل (complete only)", dividerShown: count > 0 }));
await context.close();

await browser.close();

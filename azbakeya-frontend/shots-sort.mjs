// Screenshots of the sort list, at the phone and the desk, in Arabic.
// Run against the built site served locally: `next start` on 3000.
import { chromium } from "playwright-core";

const BASE = "http://127.0.0.1:3000";

(async () => {
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  for (const shot of [
    { width: 390, height: 900, tag: "p390", scale: 2 },
    { width: 1440, height: 1000, tag: "d1440", scale: 1 },
  ]) {
    const context = await browser.newContext({
      viewport: { width: shot.width, height: shot.height },
      deviceScaleFactor: shot.scale,
      locale: "ar-EG",
    });
    const page = await context.newPage();
    await page.goto(`${BASE}/browse`, { waitUntil: "networkidle", timeout: 60000 });

    const trigger = page.locator('button[aria-label^="الترتيب"]');
    await trigger.waitFor({ state: "visible", timeout: 20000 });
    await trigger.scrollIntoViewIfNeeded();
    const closedLabel = (await trigger.innerText()).trim();

    await trigger.click();
    const panel = page.locator('[role="group"][aria-label="ترتيب النتائج"]');
    await panel.waitFor({ state: "visible", timeout: 5000 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: `/downloads/sort-${shot.tag}-open.png` });

    // The rows, as the panel renders them: label + the two orders.
    const rows = await panel.locator("li").evaluateAll((items) =>
      items.map((li) => ({
        label: li.querySelector("span")?.textContent?.trim(),
        orders: [...li.querySelectorAll("button")].map((b) => ({
          label: b.getAttribute("aria-label"),
          pressed: b.getAttribute("aria-pressed"),
        })),
      })),
    );

    // Escape closes it, as a keyboard reader expects.
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    const closedAfterEscape = !(await panel.isVisible().catch(() => false));

    // Now choose a real order the API answers today: price, low to high.
    await trigger.click();
    await panel.waitFor({ state: "visible" });
    await panel.locator('button[aria-label="السعر: من الأقل"]').click();
    await page.waitForURL(/sort=price-asc/, { timeout: 20000 });
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(400);
    const chosenLabel = (await page.locator('button[aria-label^="الترتيب"]').innerText()).trim();
    await page.screenshot({ path: `/downloads/sort-${shot.tag}-price.png` });

    const prices = await page
      .locator("body")
      .evaluate(() => {
        const text = document.body.innerText;
        return [...text.matchAll(/(\d[\d,]*)\s*ج\.م/g)].map((m) => Number(m[1].replace(/,/g, "")));
      });

    // The address the reader ends on, and that going back to the default drops the parameter.
    const url = page.url();
    console.log(
      JSON.stringify({
        tag: shot.tag,
        closedLabel,
        rows,
        closedAfterEscape,
        chosenLabel,
        url,
        firstPrices: prices.slice(0, 12),
      }),
    );

    await context.close();
  }

  await browser.close();
})().catch((error) => {
  console.error("FAILED", error);
  process.exit(1);
});

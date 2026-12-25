// The sell form's publication year, shot twice: empty, and filled by the ISBN lookup.
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://127.0.0.1:3000";
const ISBN = process.env.SHOT_ISBN ?? "9780140449136";

const cookie = process.env.SESSION_COOKIE;

(async () => {
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const context = await browser.newContext({
    viewport: { width: 390, height: 1000 },
    deviceScaleFactor: 2,
    locale: "ar-EG",
  });
  if (cookie) {
    await context.addCookies([
      { name: "azb_session", value: cookie, domain: "127.0.0.1", path: "/", httpOnly: true, sameSite: "Lax" },
    ]);
  }
  const page = await context.newPage();

  await page.goto(`${BASE}/sell`, { waitUntil: "networkidle", timeout: 60000 });
  const year = page.locator("#sell-year");
  const formVisible = await page.locator("#sell-title").isVisible().catch(() => false);
  console.log(JSON.stringify({ url: page.url(), formVisible }));

  // The details section holds the bibliographic fields.
  await page.locator('button[aria-controls="sell-details"]').click();
  await year.waitFor({ state: "visible", timeout: 10000 });
  const emptyValue = await year.inputValue();
  const label = (await page.locator('label[for="sell-year"]').innerText()).trim();
  await year.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  const box = await year.boundingBox();
  await page.screenshot({
    path: "/downloads/sell-year-empty.png",
    clip: { x: 0, y: Math.max(0, box.y - 120), width: 390, height: 340 },
  });

  // The ISBN box lives behind the cover panel's own button.
  await page.getByRole("button", { name: "ISBN", exact: true }).click();
  await page.locator("#sell-isbn").waitFor({ state: "visible", timeout: 10000 });

  // Now the lookup: type the ISBN and press the button the seller presses.
  await page.locator("#sell-isbn").fill(ISBN);
  await page.getByRole("button", { name: "ابحث", exact: true }).click();
  await page.waitForTimeout(9000);

  const filledValue = await year.inputValue();
  const status = await page.locator('[role="status"]').first().innerText().catch(() => "");
  await year.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const after = await year.boundingBox();
  await page.screenshot({
    path: "/downloads/sell-year-filled.png",
    clip: { x: 0, y: Math.max(0, (after ?? box).y - 120), width: 390, height: 340 },
  });

  console.log(JSON.stringify({ label, emptyValue, filledValue, status, isbn: ISBN }));

  await context.close();
  await browser.close();
})().catch((error) => {
  console.error("FAILED", error);
  process.exit(1);
});

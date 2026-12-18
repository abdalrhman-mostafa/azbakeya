import { chromium } from "playwright-core";

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  hasTouch: true,
  isMobile: true,
});
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto("http://localhost:3000/", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);

const track = page.locator(".shelf-track").first();
const box = await track.boundingBox();
const read = () => track.evaluate((el) => ({
  slide: el.firstElementChild?.style.transform || "none",
  scrollLeft: el.scrollLeft,
  url: location.pathname,
}));
const before = await read();

const cdp = await ctx.newCDPSession(page);
const y = Math.round(box.y + 130);
const startX = Math.round(box.x + box.width - 60);
await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: startX, y }] });
for (let i = 1; i <= 10; i++) {
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: startX - i * 15, y }],
  });
  await page.waitForTimeout(16);
}
await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
await page.waitForTimeout(1200);
const afterTouch = await read();

await page.keyboard.press("Tab"); // leave the shelf; then test the button
await page.locator(".shelf-track").first().focus();
await page.keyboard.press("ArrowRight");
await page.waitForTimeout(900);
const afterKey = await read();

await browser.close();
console.log(JSON.stringify({ before, afterTouch, afterKey, errors }, null, 1));

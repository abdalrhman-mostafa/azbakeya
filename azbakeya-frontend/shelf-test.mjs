import { chromium } from "playwright-core";

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--font-render-hinting=none"],
});

const out = {};
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 1,
    hasTouch: w < 500,
    isMobile: w < 500,
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("http://localhost:3000/", { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);

  const track = page.locator(".shelf-track").first();
  const read = () =>
    track.evaluate((el) => {
      const first = el.firstElementChild;
      const second = el.children[1];
      return {
        drag: el.dataset.drag ?? "off",
        slide: first ? first.style.transform || "none" : "missing",
        slide2: second ? second.style.transform || "none" : "missing",
        scrollLeft: el.scrollLeft,
        prevDisabled: el.parentElement?.querySelector("button")?.disabled ?? null,
        nextDisabled: el.parentElement?.querySelectorAll("button")[1]?.disabled ?? null,
      };
    });

  const before = await read();

  const box = await track.boundingBox();
  const cy = box.y + 120;
  await page.mouse.move(box.x + box.width - 80, cy);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(box.x + box.width - 80 - i * 20, cy, { steps: 1 });
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await page.waitForTimeout(1000);
  const afterDrag = await read();

  await track.focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(900);
  const afterKey = await read();
  await page.keyboard.press("Home");
  await page.waitForTimeout(900);
  const afterHome = await read();

  out[w] = { before, afterDrag, afterKey, afterHome, errors };
  await ctx.close();
}
// the native fallback: reduced motion, no engine, the track is a plain scroller
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto("http://localhost:3000/", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const track = page.locator(".shelf-track").first();
  const before = await track.evaluate((el) => ({ drag: el.dataset.drag ?? "off", overflowX: getComputedStyle(el).overflowX, scrollLeft: el.scrollLeft }));
  await track.evaluate((el) => el.scrollBy({ left: 400 }));
  await page.waitForTimeout(400);
  const after = await track.evaluate((el) => ({ scrollLeft: el.scrollLeft }));
  out.reducedMotion = { before, after };
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify(out, null, 1));

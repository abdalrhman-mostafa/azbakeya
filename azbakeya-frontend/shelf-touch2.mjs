import { chromium } from "playwright-core";

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
});
const page = await ctx.newPage();
await page.goto("http://localhost:3000/", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);

await page.locator(".shelf-track").first().scrollIntoViewIfNeeded();
await page.waitForTimeout(600);
const result = await page.evaluate(async () => {
  const track = document.querySelector(".shelf-track");
  const diag = { drag: track.dataset.drag, top: track.getBoundingClientRect().top };
  const rect = track.getBoundingClientRect();
  const y = rect.top + 130;
  const x0 = rect.right - 60;
  const touch = (x, y2) => new Touch({ identifier: 1, target: track, clientX: x, clientY: y2, pageX: x, pageY: y2 });
  const fire = (type, target, t) =>
    target.dispatchEvent(new TouchEvent(type, { touches: type === "touchend" ? [] : [t], bubbles: true, cancelable: true }));
  const before = track.firstElementChild.style.transform;
  fire("touchstart", track, touch(x0, y));
  for (let i = 1; i <= 10; i++) {
    fire("touchmove", window, touch(x0 - i * 18, y));
    await new Promise((r) => setTimeout(r, 20));
  }
  fire("touchend", window, touch(x0 - 180, y));
  await new Promise((r) => setTimeout(r, 1400));
  return { diag, before, after: track.firstElementChild.style.transform, path: location.pathname };
});
await browser.close();
console.log(JSON.stringify(result));


import { chromium } from "playwright-core";

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--font-render-hinting=none"],
});
const base = "http://127.0.0.1:3111";
const errors = [];
const problems = [];

async function run(width, height, jobs, tag) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(tag + " " + String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(tag + " " + m.text()); });
  for (const job of jobs) {
    await page.goto(base + job.path, { waitUntil: "networkidle" });
    await page.waitForTimeout(350);
    if (job.click) {
      try { await page.getByRole("button", { name: job.click }).first().click(); await page.waitForTimeout(450); }
      catch (e) { problems.push(tag + " click failed: " + job.click); }
    }
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (ov > 0) problems.push(tag + " " + job.name + " overflowX=" + ov);
    await page.screenshot({ path: "/downloads/shots/" + job.name + ".png", fullPage: !!job.full });
  }
  await ctx.close();
}

const full = [
  { path: "/", name: "d-home", full: true },
  { path: "/browse", name: "d-browse", full: true },
  { path: "/books/bk-03", name: "d-book", full: true },
  { path: "/sell", name: "d-sell", full: true },
  { path: "/dashboard", name: "d-dashboard", full: true },
  { path: "/messages", name: "d-messages", full: true },
  { path: "/sellers/s3", name: "d-seller", full: true },
  { path: "/exchanges", name: "d-exchanges", full: true },
  { path: "/about", name: "d-about", full: true },
  { path: "/browse?q=zzzz", name: "d-empty", full: false },
  { path: "/books/bk-03", name: "d-modal", click: "Contact Seller", full: false }
];
await run(1440, 900, full, "w1440");
await run(1024, 768, [{ path: "/", name: "t-home", full: true }, { path: "/browse", name: "t-browse", full: true }, { path: "/books/bk-03", name: "t-book", full: true }], "w1024");
await run(768, 1024, [{ path: "/", name: "b-home", full: true }, { path: "/browse", name: "b-browse", full: true }, { path: "/sell", name: "b-sell", full: true }], "w768");
await run(390, 844, [{ path: "/", name: "m-home", full: true }, { path: "/browse", name: "m-browse", full: false }, { path: "/browse", name: "m-drawer", click: "Filters", full: false }, { path: "/books/bk-03", name: "m-book", full: true }, { path: "/dashboard", name: "m-dashboard", full: false }], "w390");

console.log("PROBLEMS " + JSON.stringify(problems));
console.log("ERRORS " + JSON.stringify(errors.slice(0, 6)));
await browser.close();

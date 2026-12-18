import { chromium } from "playwright-core";
import fs from "node:fs";

const outDir = process.argv[2] || "/downloads/shots/before";
const bookId = process.argv[3];
const tag = process.argv[4] || "before";
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--font-render-hinting=none", "--force-device-scale-factor=1"],
});

const paths = ["/", "/browse", `/books/${bookId}`];
const widths = [[1440, 900], [1024, 768], [768, 1024], [390, 844]];
const problems = [];
const errors = [];

for (const [w, h] of widths) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${tag}@${w} ${String(e)}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${tag}@${w} ${m.text()}`); });
  for (const p of paths) {
    await page.goto("http://localhost:3000" + p, { waitUntil: "networkidle", timeout: 60000 });
    await page.waitForTimeout(700);
    const info = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      height: document.documentElement.scrollHeight,
      fonts: {
        fraunces: document.fonts.check("600 20px Fraunces"),
        archivo: document.fonts.check("400 12px Archivo"),
      },
      brokenImages: [...document.images].filter((i) => i.complete && i.naturalWidth === 0).length,
      images: document.images.length,
    }));
    if (info.overflow > 0) problems.push(`${tag} ${p} @${w} overflowX=${info.overflow}`);
    if (info.brokenImages > 0) problems.push(`${tag} ${p} @${w} brokenImages=${info.brokenImages}`);
    const name = `${p.replace(/\//g, "_").replace(/^_/, "") || "home"}-${w}`;
    await page.screenshot({ path: `${outDir}/${name}.png`, fullPage: true });
    console.log(`${tag} ${w} ${p} h=${info.height} fonts=${JSON.stringify(info.fonts)} imgs=${info.images}`);
  }
  await ctx.close();
}
await browser.close();
console.log("PROBLEMS " + JSON.stringify(problems));
console.log("ERRORS " + JSON.stringify(errors.slice(0, 12)));

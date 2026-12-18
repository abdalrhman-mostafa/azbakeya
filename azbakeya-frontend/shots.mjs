import { chromium } from "playwright-core";

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--font-render-hinting=none"],
});

const base = "http://127.0.0.1:3111";
const errors = [];
const problems = [];

async function shoot(width, height, paths, tag, full) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(tag + " " + String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(tag + " " + m.text()); });
  for (const p of paths) {
    await page.goto(base + p, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    const info = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      fonts: {
        fraunces: document.fonts.check("600 20px Fraunces"),
        archivo: document.fonts.check("400 12px Archivo"),
        ruqaa: document.fonts.check("400 30px Aref Ruqaa"),
        amiri: document.fonts.check("400 15px Amiri"),
        cairo: document.fonts.check("400 13px Cairo"),
      },
    }));
    if (info.overflow > 0) problems.push(tag + " " + p + " overflowX=" + info.overflow);
    const name = tag + "-" + p.replace(/\//g, "_").replace(/^_/, "") || "root";
    await page.screenshot({ path: "/downloads/shots/" + name + ".png", fullPage: full });
    if (p === "/" || p === "/browse") console.log(tag + " " + p + " fonts=" + JSON.stringify(info.fonts));
  }
  await ctx.close();
}

await shoot(1440, 900, ["/", "/browse", "/books/bk-03", "/sell", "/dashboard", "/messages", "/sellers/s3", "/about"], "w1440", true);
await shoot(1024, 768, ["/", "/browse", "/books/bk-03"], "w1024", true);
await shoot(768, 1024, ["/", "/browse", "/books/bk-03"], "w768", true);
await shoot(390, 844, ["/", "/browse", "/books/bk-03"], "w390", true);

console.log("PROBLEMS " + JSON.stringify(problems));
console.log("ERRORS " + JSON.stringify(errors.slice(0, 6)));
await browser.close();

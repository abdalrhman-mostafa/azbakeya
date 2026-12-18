import { chromium } from "playwright-core";
import fs from "node:fs";
import sharp from "sharp";

const base = process.env.BASE ?? "http://127.0.0.1:3111";
const out = "/downloads/verify";
fs.mkdirSync(out, { recursive: true });

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " :: " + detail : ""));
};

// Two real photos, so the upload path has something to carry.
await sharp({ create: { width: 700, height: 950, channels: 3, background: { r: 178, g: 118, b: 62 } } })
  .composite([{ input: Buffer.from(
    `<svg width="700" height="950"><text x="40" y="300" font-size="64" fill="#f7f1e6">Azbakeya</text><text x="40" y="400" font-size="40" fill="#f7f1e6">front cover photo</text></svg>`), top: 0, left: 0 }])
  .jpeg()
  .toFile("/tmp/photo-front.jpg");
await sharp({ create: { width: 700, height: 950, channels: 3, background: { r: 90, g: 110, b: 80 } } })
  .jpeg()
  .toFile("/tmp/photo-back.jpg");

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const consoleErrors = [];
page.on("pageerror", (e) => consoleErrors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });

// ---- sign in as a seeded individual seller
await page.goto(base + "/login", { waitUntil: "networkidle" });
await page.fill("#login-email", "nour.hassan@azbakeya.test");
await page.fill("#login-password", "Azbakeya2026");
await Promise.all([page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20000 }), page.click('button[type="submit"]')]);
check("signed in", !new URL(page.url()).pathname.startsWith("/login"), page.url());

// ---- 1. publish with an empty form
await page.goto(base + "/sell", { waitUntil: "networkidle" });
await page.click('form button[type="submit"]');
await page.waitForSelector('form div[role="alert"]', { timeout: 5000 });
const summary = await page.textContent('form div[role="alert"]');
const summaryItems = await page.$$eval('form div[role="alert"] li', (nodes) => nodes.map((n) => n.textContent?.trim()));
const focused = await page.evaluate(() => document.activeElement?.id ?? "");
const titleError = await page.$("#sell-title-error");
const titleUnderField = await page.evaluate(() => {
  const box = document.querySelector("#sell-title");
  return box?.getAttribute("aria-invalid");
});
// The summary is at the top of the form; the focus check above already proved the page moved to
// the first field, so this shot scrolls back up to show what the seller was told.
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(200);
await page.screenshot({ path: out + "/01-empty-publish-summary.png", fullPage: false });
check("empty publish shows a summary", Boolean(summary && summary.length > 10), summary ?? "");
check("summary lists each missing field", summaryItems.length >= 4, JSON.stringify(summaryItems));
check("first invalid field is focused", focused === "sell-title", focused);
check("the title field is marked inline", Boolean(titleError) && titleUnderField === "true", `aria-invalid=${titleUnderField}`);

// clicking a summary item moves to that field
await page.click('form div[role="alert"] li:nth-child(3) button');
await page.waitForTimeout(400);
const afterClick = await page.evaluate(() => document.activeElement?.id ?? "");
check("a summary item focuses its field", afterClick !== "sell-title" && afterClick.startsWith("sell-"), afterClick);

// ---- 2. a bad ISBN is reported under the ISBN box, not under the title
await page.fill("#sell-title", "الرحلة الأخيرة");
await page.fill("#sell-author", "نور حسن");
await page.fill("#sell-description", "نسخة مستعملة بحالة جيدة، بدون كتابة داخلها.");
await page.fill("#sell-price", "180");
await page.fill("#sell-isbn", "1234567890123");
await page.click('form button[type="submit"]');
await page.waitForTimeout(600);
const isbnError = await page.textContent("#sell-isbn-error").catch(() => null);
const titleErrorAfter = await page.$("#sell-title-error");
await page.screenshot({ path: out + "/02-bad-isbn-under-isbn.png", fullPage: false });
check("the ISBN message is under the ISBN field", Boolean(isbnError && /ISBN-13/.test(isbnError)), isbnError ?? "");
check("nothing is reported under the title", titleErrorAfter === null);

// ---- 3. edition and pages left empty, photos uploaded, publish
await page.fill("#sell-isbn", "9780062315007");
await page.fill("#sell-edition", "");
await page.fill("#sell-pages", "");
await page.fill("#sell-whatsapp", "");
await page.fill("#sell-facebook", "");
await page.setInputFiles('input[aria-label="Add listing photos"]', ["/tmp/photo-front.jpg", "/tmp/photo-back.jpg"]);
await page.waitForTimeout(300);
const previews = await page.$$eval('form ul img', (nodes) => nodes.length);
check("the chosen photos are previewed before publishing", previews >= 2, String(previews));

const listingCreated = page.waitForResponse(
  (response) => /\/api\/listings$/.test(new URL(response.url()).pathname) && response.request().method() === "POST",
  { timeout: 20000 },
);
await page.click('form button[type="submit"]');
const createdResponse = await listingCreated;
const createdBody = await createdResponse.json().catch(() => null);
const listingId = createdBody?.listing?.id;
check("the listing was created", createdResponse.status() === 201 && Boolean(listingId), `${createdResponse.status()} ${listingId ?? ""}`);

await page.waitForSelector("text=Listing published", { timeout: 20000 });
const failureBox = await page.$('div[role="alert"]:has-text("photo")');
await page.screenshot({ path: out + "/03-published.png", fullPage: false });
check("publishing with edition and pages empty is accepted", failureBox === null, failureBox ? await page.textContent('div[role="alert"]') : "no failures reported");

// ---- 4. the photos are on the listing
await page.goto(`${base}/books/${listingId}`, { waitUntil: "networkidle" });
const photoInfo = await page.evaluate(() => {
  const images = Array.from(document.querySelectorAll("img")).filter((img) => img.src.includes("/api/dev/uploads/"));
  return images.map((img) => ({ src: img.getAttribute("src"), loaded: img.complete && img.naturalWidth > 0, width: img.naturalWidth }));
});
const thumbs = await page.$$eval('ul[aria-label="Photos"] button', (nodes) => nodes.map((n) => n.getAttribute("aria-label")));
await page.screenshot({ path: out + "/04-listing-gallery.png", fullPage: false });
check("the listing gallery shows the uploaded photos", photoInfo.some((img) => img.loaded), JSON.stringify(photoInfo));
check("both photos are in the gallery", thumbs.length === 2, JSON.stringify(thumbs));

// ---- 5. exchanges are reachable from the account menu and the dashboard
await page.goto(base + "/dashboard", { waitUntil: "networkidle" });
const dashboardLink = await page.$('a[href="/exchanges"]');
const dashboardText = dashboardLink ? (await dashboardLink.textContent())?.trim() : null;
await page.screenshot({ path: out + "/05-dashboard-exchanges.png", fullPage: false });
check("the dashboard links to book exchanges", Boolean(dashboardLink), dashboardText ?? "");

// The account menu is the second menu button in the header (the bell is the first).
await page.locator('header button[aria-haspopup="menu"]').last().click();
await page.waitForTimeout(300);
const menuLink = await page.locator('header [role="menu"] a[href="/exchanges"]').last();
const menuText = (await menuLink.count()) > 0 ? (await menuLink.textContent())?.trim() : null;
const accountMenu = await page.locator('header [role="menu"]').last().textContent().catch(() => "");
await page.screenshot({ path: out + "/06-account-menu-exchanges.png", fullPage: false });
check("the account menu links to book exchanges", (await menuLink.count()) > 0, `${menuText ?? ""} | menu=${(accountMenu ?? "").slice(0, 120)}`);

await page.goto(base + "/exchanges", { waitUntil: "networkidle" });
const exchangeHeading = await page.textContent("h1");
check("the exchanges page opens", /exchang/i.test(exchangeHeading ?? ""), exchangeHeading ?? "");

// ---- 6. a draft still saves with almost nothing filled in
await page.goto(base + "/sell", { waitUntil: "networkidle" });
await page.fill("#sell-title", "مسودة");
await page.fill("#sell-price", "75");
await page.click('form button:has-text("Save Draft")');
await page.waitForSelector("text=Draft saved", { timeout: 15000 });
check("a draft saves with a title only", true);

console.log("CONSOLE ERRORS: " + JSON.stringify(consoleErrors.slice(0, 10)));
fs.writeFileSync(out + "/results.json", JSON.stringify({ results, consoleErrors }, null, 2));
console.log("SUMMARY " + results.filter((r) => r.ok).length + "/" + results.length + " passed");
await browser.close();

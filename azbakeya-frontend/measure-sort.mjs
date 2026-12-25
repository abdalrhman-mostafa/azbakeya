// Measurements for the sort control: does the panel stay on screen, does the row overflow, and do
// the two boxes meet where they should. Also shoots the row at its longest label.
import { chromium } from "playwright-core";

const BASE = "http://127.0.0.1:3000";

(async () => {
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });

  const out = [];
  for (const width of [390, 1440]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      deviceScaleFactor: 2,
      locale: "ar-EG",
    });
    const page = await context.newPage();

    for (const sort of ["recent", "price-asc", "pages-desc", "published-desc"]) {
      await page.goto(`${BASE}/browse?sort=${sort}`, { waitUntil: "networkidle", timeout: 60000 });
      const trigger = page.locator('button[aria-label^="الترتيب"]');
      await trigger.waitFor({ state: "visible" });
      await trigger.scrollIntoViewIfNeeded();

      const row = page.locator('button[aria-label^="الترتيب"]').locator("xpath=../../..");
      const rowBox = await row.boundingBox();
      const overflow = await row.evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
      const triggerBox = await trigger.boundingBox();
      const label = (await trigger.innerText()).trim();

      await trigger.click();
      const panel = page.locator('[role="group"][aria-label="ترتيب النتائج"]');
      await panel.waitFor({ state: "visible" });
      await page.waitForTimeout(220);
      const panelBox = await panel.boundingBox();

      const geometry = {
        width,
        sort,
        label,
        rowOverflows: overflow.scrollWidth > overflow.clientWidth + 1,
        row: { x: Math.round(rowBox.x), y: Math.round(rowBox.y), w: Math.round(rowBox.width), h: Math.round(rowBox.height) },
        trigger: { x: Math.round(triggerBox.x), y: Math.round(triggerBox.y), w: Math.round(triggerBox.width), h: Math.round(triggerBox.height) },
        panel: { x: Math.round(panelBox.x), y: Math.round(panelBox.y), w: Math.round(panelBox.width), h: Math.round(panelBox.height) },
        gapBetween: Math.round(panelBox.y - (triggerBox.y + triggerBox.height)),
        panelInsideViewport: panelBox.x >= 0 && panelBox.x + panelBox.width <= width + 0.5,
      };
      out.push(geometry);

      if (sort === "pages-desc" || sort === "published-desc") {
        await page.screenshot({
          path: `/downloads/sort-row-${width}-${sort}.png`,
          clip: {
            x: 0,
            y: Math.max(0, triggerBox.y - 60),
            width,
            height: Math.min(500, Math.max(300, panelBox.y + panelBox.height - triggerBox.y + 70)),
          },
        });
      }

      // the panel closes on a press outside it
      await page.mouse.click(5, 5);
      await page.waitForTimeout(200);
      geometry.closedOnOutsidePress = !(await panel.isVisible().catch(() => false));
      await page.keyboard.press("Escape");
    }

    await context.close();
  }

  // The English page carries the same control.
  const context = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await page.goto(`${BASE}/en/browse`, { waitUntil: "networkidle", timeout: 60000 });
  const en = page.locator('button[aria-label^="Sort"]');
  await en.waitFor({ state: "visible" });
  await en.scrollIntoViewIfNeeded();
  const enLabel = (await en.innerText()).trim();
  await en.click();
  const enPanel = page.locator('[role="group"][aria-label="Sort the results"]');
  await enPanel.waitFor({ state: "visible" });
  await page.waitForTimeout(220);
  const enBox = await en.boundingBox();
  const enPanelBox = await enPanel.boundingBox();
  await page.screenshot({
    path: "/downloads/sort-en-390-open.png",
    clip: { x: 0, y: Math.max(0, enBox.y - 60), width: 390, height: 460 },
  });
  out.push({ english: enLabel, panelInsideViewport: enPanelBox.x >= 0 && enPanelBox.x + enPanelBox.width <= 390.5 });
  await context.close();

  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})().catch((error) => {
  console.error("FAILED", error);
  process.exit(1);
});

import { expect, test } from "@playwright/test";

for (const preference of ["app", "system", "neither"]) {
  test(`paged animation respects ${preference} motion preferences`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: preference === "system" ? "reduce" : "no-preference" });
    await page.addInitScript((reducedMotion) => {
      localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: {
        mockMode: true, readerMode: "LTR", pageSpread: "SINGLE", pageTransition: "fade", reducedMotion,
      } }));
    }, preference === "app");
    await page.goto("/reader/20002");
    const image = (n: number) => page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page " + n, exact: true });
    await expect(image(1)).toBeVisible();
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 2000));
    await page.getByRole("region", { name: "Reading surface", exact: true }).press("ArrowRight");
    // Freeze the transition at its start. Reduced motion must commit immediately.
    if (preference === "neither") {
      await expect(image(1)).toBeAttached();
      await page.clock.runFor(300);
    }
    await expect(image(2)).toBeAttached({ timeout: 3000 });
  });
}

test("strip chapter start clears the compact title without moving the reading position", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("yomikura-settings", JSON.stringify({
    version: 0, state: { mockMode: true, readerMode: "WEBTOON", experience: { reader: { hideControlsOnScroll: false } } },
  })));
  await page.goto("/reader/20002");
  const start = page.locator(".yomi-reader-start");
  const header = page.locator(".yomi-reader-header-row");
  await expect(header).toBeVisible();
  await expect(page.locator('[id^="reader-page-"] img').first()).toBeVisible();
  // Real wheel input cancels the initial page alignment before revealing the boundary.
  await page.mouse.move(180, 380);
  await page.mouse.wheel(0, -900);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(start).toBeVisible();
  await expect(page.locator(".yomi-reader-mode-hint")).toBeHidden();
  const headerBottom = await header.evaluate(el => el.getBoundingClientRect().bottom);
  const top = await start.evaluate(el => el.getBoundingClientRect().top + window.scrollY);
  expect(top).toBeGreaterThan(headerBottom);
  const scroll = Math.round(top - headerBottom / 2);
  await page.mouse.wheel(0, scroll);
  await expect.poll(() => start.evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(headerBottom);
  await expect(start).toBeHidden();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(start).toBeVisible();
  await expect.poll(() => start.evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(top, 0);
});

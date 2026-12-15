import { expect, test, type Locator, type Page } from "@playwright/test";

async function enter(page: Page, preference: "app" | "system" | "normal") {
  await page.setViewportSize({ width: 1366, height: 860 });
  await page.emulateMedia({ reducedMotion: preference === "system" ? "reduce" : "no-preference" });
  await page.addInitScript((reducedMotion) => {
    localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: {
      mockMode: true, themeMode: "dark", reducedMotion, autoDownloadCount: 0,
    } }));
  }, preference === "app");
  await page.route("**/api/graphql", route => route.abort());
  await page.goto("/library");
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
}

// A press can move the glyph or the button. Never shrink both or move the hit target twice.
async function hold(page: Page, target: Locator, scale: string, glyph?: string) {
  await target.hover();
  await page.mouse.down();
  try {
    await expect(target).toHaveCSS("transform", "none");
    await expect(target).toHaveCSS("scale", scale);
    if (glyph) await expect(target.locator("svg").first()).toHaveCSS("scale", glyph);
  } finally {
    await page.mouse.move(1, 1);
    await page.mouse.up();
  }
  await expect(target).toHaveCSS("scale", "none");
  if (glyph) await expect(target.locator("svg").first()).toHaveCSS("scale", "none");
}

function marker(target: Locator) {
  return target.evaluate(el => getComputedStyle(el, "::before").animationName);
}

for (const preference of ["normal", "system", "app"] as const) {
  test(`Web navigation, tools, dialogs and reading controls respect ${preference} motion`, async ({ page }) => {
    await enter(page, preference);
    const reduced = preference !== "normal";
    const rail = page.getByRole("navigation", { name: "Primary navigation" });
    const updates = rail.getByRole("link", { name: "Updates", exact: true });
    const library = rail.getByRole("link", { name: "Library", exact: true });
    const filter = page.getByRole("button", { name: "Filters", exact: true });
    await hold(page, filter, reduced ? "none" : "0.975");
    await expect(filter).toHaveAttribute("aria-expanded", "false");
    if (reduced) await hold(page, updates, "none");
    await updates.click();
    await expect(updates).toHaveAttribute("aria-current", "page");
    await expect.poll(() => marker(updates)).toBe(reduced ? "none" : "room-settle");
    const icon = updates.locator("svg").first();
    await expect(icon).toHaveCSS("animation-name", reduced ? "none" : "yomi-nav-icon-enter");
    if (!reduced) {
      await expect(icon).toHaveCSS("animation-duration", "0.24s");
      await expect(library.locator("svg")).toHaveCSS("animation-duration", "0.16s");
    }
    await library.click();
    const quick = page.getByRole("button", { name: "Quick Open", exact: true });
    await hold(page, quick, "none", reduced ? "none" : "0.94");
    await quick.press("Enter");
    const commands = page.getByRole("dialog", { name: "Quick Open", exact: true });
    await expect(commands).toHaveCSS("animation-name", reduced ? "none" : "room-arrive");
    await page.keyboard.press("Escape");
    await expect(quick).toBeFocused();

    const settings = page.getByRole("link", { name: "Settings", exact: true });
    if (reduced) await hold(page, settings, "none");
    await settings.press("Enter");
    const window = page.getByRole("dialog", { name: "Settings", exact: true });
    const reader = window.getByRole("button", { name: "Reader", exact: true });
    await reader.click();
    await expect(reader).toHaveAttribute("aria-current", "page");
    await expect.poll(() => marker(reader)).toBe(reduced ? "none" : "room-settle");
    const toggle = window.locator("#reader-auto-delete");
    const before = await toggle.isChecked();
    await toggle.press("Space");
    await expect(toggle).toBeChecked({ checked: !before });
    const ms = await toggle.evaluate(el => parseFloat(getComputedStyle(el, "::before").transitionDuration) * 1000);
    if (reduced) expect(ms).toBeLessThan(1);
    else expect(ms).toBeCloseTo(160);
    await toggle.press("Space");
    await expect(toggle).toBeChecked({ checked: before });
    await page.keyboard.press("Escape");
    await expect(settings).toBeFocused();

    await page.goto("/reader/20002");
    const back = page.locator(".yomi-reader-back");
    await hold(page, back, "none", reduced ? "none" : "0.94");
    await expect(page).toHaveURL(/\/reader\/20002/);
  });
}

test("switching destinations quickly keeps one marker and respects a live motion change", async ({ page }) => {
  await enter(page, "normal");
  const rail = page.getByRole("navigation", { name: "Primary navigation" });
  const updates = rail.getByRole("link", { name: "Updates", exact: true });
  const history = rail.getByRole("link", { name: "History", exact: true });
  await updates.press("Enter");
  await history.press("Enter");
  await expect(rail.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(history).toHaveAttribute("aria-current", "page");
  await expect.poll(() => marker(updates)).toBe("none");
  const gear = page.getByRole("link", { name: "Settings", exact: true });
  await gear.hover();
  await expect(gear.locator("svg")).toHaveCSS("rotate", "22deg");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(gear.locator("svg")).toHaveCSS("rotate", "none");
  await expect.poll(() => marker(history)).toBe("none");
  await expect(history).toHaveAttribute("aria-current", "page");
  await expect(history.locator("svg")).toHaveCSS("animation-name", "none");
});

test("compact Web navigation and More respond without losing the current destination", async ({ page }) => {
  await enter(page, "normal");
  await page.setViewportSize({ width: 820, height: 1040 });
  const nav = page.getByRole("navigation", { name: "Mobile navigation", exact: true });
  const more = nav.getByRole("button", { name: "More", exact: true });
  const menu = page.getByRole("dialog", { name: "More destinations" });
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    await page.emulateMedia({ reducedMotion });
    const reduced = reducedMotion === "reduce";
    await hold(page, more, "none", reduced ? "none" : "0.94");
    await more.click();
    await expect(menu).toHaveCSS("animation-name", reduced ? "none" : "room-arrive");
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
    await expect(nav.getByRole("link", { name: "Library", exact: true })).toHaveAttribute("aria-current", "page");
  }
});

test("Settings keeps icons centered, the focused arrow clear and headings aligned with the content", async ({ page }) => {
  await enter(page, "app");
  await page.goto("/settings/statistics");
  const heading = page.locator(".prefs-head");
  await expect(heading).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1440, 1280, 1024, 855, 820, 768, 624]) {
    await page.setViewportSize({ width, height: width === 624 ? 556 : 768 });
    const compact = width <= 768;
    const buttons = heading.locator("button:visible");
    await expect(buttons).toHaveCount(compact ? 3 : 1);
    await buttons.first().focus();
    const errors = await heading.evaluate(header => {
      const title = header.querySelector("h2")!.getBoundingClientRect();
      const content = document.querySelector(".yomi-settings-content")!;
      const left = content.getBoundingClientRect().left + parseFloat(getComputedStyle(content).paddingLeft);
      const controls = [...header.querySelectorAll("button")].filter(button => button.offsetWidth);
      const first = controls[0];
      const rect = first.getBoundingClientRect();
      const style = getComputedStyle(first);
      const issues: string[] = [];
      const split = controls.length === 1;
      if (Math.abs(left - (split ? title.left : rect.left)) > 1) issues.push("content inset");
      if (Math.abs(title.top + title.height / 2 - rect.top - rect.height / 2) > 1) issues.push("vertical alignment");
      if (split) {
        const side = document.querySelector(".prefs-side header")!.getBoundingClientRect();
        if (Math.abs(side.top + side.height / 2 - title.top - title.height / 2) > 1) issues.push("sidebar heading");
      } else if (title.left - rect.right - parseFloat(style.outlineWidth) - parseFloat(style.outlineOffset) < 8) {
        issues.push("focus clearance");
      }
      for (const control of controls) {
        const a = control.getBoundingClientRect();
        const b = control.querySelector("svg")!.getBoundingClientRect();
        if (Math.abs(a.x + a.width / 2 - b.x - b.width / 2) > 0.5 ||
            Math.abs(a.y + a.height / 2 - b.y - b.height / 2) > 0.5) issues.push(control.ariaLabel ?? "icon");
      }
      if (header.scrollWidth > header.clientWidth) issues.push("overflow");
      return issues;
    });
    expect(errors, `Settings at ${width}px`).toEqual([]);
  }
});

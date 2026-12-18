import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir } from "node:fs/promises";
import { PALETTES, rgb } from "../../src/theme/palettes";

const evidence = ".cache/sidebar-atmosphere-2026-10-25/screens";
async function demo(page: Page, palette = "ember", mode = "dark") {
  await page.addInitScript(({ palette, mode }) => {
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { mockMode: true, colorPalette: palette, themeMode: mode, autoDownloadCount: 0, pageTransition: "none" } }));
  }, { palette, mode });
  await page.route("**/api/graphql", (route) => route.abort());
  await page.goto("/library");
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await expect(page.locator(".yomi-logo-image").first()).toHaveJSProperty("src", new URL(`/identity/logo-${palette}.webp`, page.url()).href);
  await page.evaluate(() => document.fonts.ready);
  await mkdir(evidence, { recursive: true });
}
async function noSeriousViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(result.violations.filter((item) => ["critical", "serious"].includes(item.impact ?? "")).map((item) => ({ id: item.id, targets: item.nodes.map((node) => node.target) }))).toEqual([]);
}

async function expectPaletteArtToFit(page: Page) {
  const cards = page.locator(".yomi-palette-card");
  await expect(cards).toHaveCount(4);
  for (const card of await cards.all()) {
    await expect(card.locator(".prefs-landscape")).toBeVisible();
    expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  for (const image of await page.locator(".prefs-scene img, .yomi-palette-spirit").all()) {
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((el:HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  }
}

async function openCompactSettings(page: Page) {
  await page.getByRole("navigation", { name: "Mobile navigation", exact: true }).getByRole("button", { name: "More", exact: true }).click();
  const destinations = page.getByRole("dialog", { name: "More destinations", exact: true });
  await expect(destinations).toBeInViewport();
  await destinations.getByRole("link", { name: "Settings", exact: true }).click();
}
for (const palette of ["ember", "sakura", "forest", "moonstone"]) for (const mode of ["dark", "light"]) {
  test(`${palette} ${mode} coordinates branding and readable library/settings controls`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1024 });
    await demo(page, palette, mode);
    await expect(page.locator("html")).toHaveAttribute("data-palette", palette);
    const scene = page.locator(".yomi-sidebar-companion img:visible");
    await expect(scene).toHaveJSProperty("src", new URL(`/identity/sidebar-${palette}-${mode}.webp`, page.url()).href);
    await expect.poll(() => scene.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    await noSeriousViolations(page);
    await page.screenshot({ path: `${evidence}/library-${palette}-${mode}.png` });
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Appearance and theme", exact: true })).toBeVisible();
    await expectPaletteArtToFit(page);
    await noSeriousViolations(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${evidence}/appearance-${palette}-${mode}.png` });
  });
}
test("palette and companion preferences persist after reload without changing the fixed app icon", async ({ page }) => {
  await demo(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Forest", exact: true }).click();
  await page.getByRole("button", { name: "Light", exact: true }).click();
  await page.getByRole("checkbox", { name: "Show reading spirit", exact: true }).uncheck();
  const icon = await page.locator('link[rel="icon"]').getAttribute("href");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "forest");
  await expect(page.locator("html")).toHaveClass(/light-theme/);
  await expect(page.getByRole("checkbox", { name: "Show reading spirit", exact: true })).not.toBeChecked();
  await expect(page.locator(".yomi-sidebar-companion img")).toHaveCount(0);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", icon!);
  await expect(page.locator(".yomi-logo-image").first()).toHaveJSProperty("src", new URL("/identity/logo-forest.webp", page.url()).href);
});
for (const height of [600, 683]) test(`sidebar scene leaves utility navigation visible at ${height}px`, async ({ page }) => {
  await page.setViewportSize({ width: 1234, height });
  await demo(page);
  for (const name of ["Library", "Downloads", "History", "Settings"]) await expect(page.getByRole("link", { name, exact: true })).toBeInViewport();
  const scene = page.locator(".yomi-sidebar-scene");
  await expect(scene).toBeInViewport();
  expect(await scene.evaluate((element) => getComputedStyle(element.querySelector("img")!).maskImage)).toContain("linear-gradient");
  await page.screenshot({ path: `${evidence}/sidebar-short-${height}.png` });
});
test("system mode follows changes in the preferred appearance", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await demo(page, "moonstone", "system");
  await expect(page.locator("html")).not.toHaveClass(/light-theme/);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveClass(/light-theme/);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).not.toHaveClass(/light-theme/);
});
test("identity remains usable on a phone with reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await demo(page, "sakura", "light");
  await openCompactSettings(page);
  await expectPaletteArtToFit(page);
  await noSeriousViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${evidence}/appearance-mobile.png` });
});
test.describe("enlarged desktop presentation", () => {
  test.use({ viewport: { width: 720, height: 512 }, deviceScaleFactor: 2 });
  test("a 200-percent equivalent viewport keeps navigation and controls reachable", async ({ page }) => {
    await demo(page, "forest", "light");
    await expect(page.getByRole("link", { name: "Add books", exact: true })).toBeVisible();
    await openCompactSettings(page);
    await expect(page.getByRole("button", { name: "Forest", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${evidence}/appearance-equivalent-200-percent.png` });
  });
});
for (const mode of ["dark", "light"]) test(`first launch has a coherent ${mode} identity without visible technical setup`, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1024 });
  await page.addInitScript((mode) => { localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { mockMode: false, themeMode: mode, colorPalette: "ember" } })); }, mode);
  await page.route("**/api/graphql", (route) => route.abort());
  await page.goto("/library");
  await expect(page.getByRole("button", { name: "Try demo · Explore Demo Library", exact: true })).toBeVisible();
  await expect(page.getByText(/localhost|127\.0\.0\.1|OpenJDK/).filter({ visible: true })).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await noSeriousViolations(page);
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/welcome-${mode}.png` });
});

for (const { id, light } of PALETTES) {
  test(`light ${id} keeps illustrated banners on a matching paper background`, async ({ page }) => {
    const ink = `rgb(${rgb(light.strong)})`;
    const accent = `rgb(${rgb(light.accent)})`;
    const paper = rgb(light.surface);
    const expectPaper = async (selector: string, pseudo?: string) => {
      const element = page.locator(selector);
      await expect(element).toBeVisible();
      await expect.poll(() => element.evaluate((node, part) => getComputedStyle(node, part).backgroundImage, pseudo)).toContain(paper);
    };
    await demo(page, id, "light");
    await expect(page.locator(".yomi-continue-card")).toHaveCSS("background-color", `rgb(${paper})`);
    await expect(page.locator(".yomi-continue-copy h2")).toHaveCSS("color", accent);
    await expect(page.locator(".yomi-continue-copy a")).toHaveCSS("color", ink);

    await page.goto("/manga/10001");
    await expectPaper(".folio-banner", "::before");
    await expect(page.locator("#book-title button")).toHaveCSS("color", ink);
    await expect(page.locator(".yomi-book-identity span").filter({ hasText: /completed/i })).toHaveCSS("color", ink);

    await page.goto("/browse/sources");
    await expectPaper(".bookstreet");
    await expect(page.locator(".bookstreet h2")).toHaveCSS("color", ink);
    await expect(page.locator(".bookstreet em")).toHaveCSS("color", accent);
    await expect(page.locator(".bookstreet input")).toHaveCSS("color", ink);

    await page.goto("/downloads");
    await page.getByRole("button", { name: /^On server/ }).click();
    await expectPaper(".dq-scene");
    await expect(page.locator(".dq-scene h2")).toHaveCSS("color", ink);
    await expect(page.locator(".dq-scene em")).toHaveCSS("color", accent);

    for (const route of ["updates", "history"]) {
      await page.goto("/" + route);
      await expectPaper(".journal-art", "::before");
      await expect(page.locator(".journal-art strong")).toHaveCSS("color", ink);
      await expect(page.locator(".journal-art em")).toHaveCSS("color", accent);
    }
    await page.goto("/settings/appearance");
    await expect(page.locator(".prefs-scene")).toHaveCSS("background-color", `rgb(${rgb(light.elevated)})`);
    await expect(page.locator(".prefs-scene h2")).toHaveCSS("color", ink);
  });
}

test("Discover switches its ink and artwork together when System changes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await demo(page, "ember", "system");
  await page.goto("/browse/sources");
  const title = page.locator(".bookstreet h2");
  const banner = page.locator(".bookstreet");
  await expect(title).toHaveCSS("color", "rgb(255, 241, 222)");
  const night = await banner.evaluate(node => getComputedStyle(node).backgroundImage);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(title).toHaveCSS("color", `rgb(${rgb(PALETTES[0].light.strong)})`);
  await expect(banner).not.toHaveCSS("background-image", night);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(title).toHaveCSS("color", "rgb(255, 241, 222)");
  await expect(banner).toHaveCSS("background-image", night);
});

test("artwork respects dark controls and forced colors", async ({ page }) => {
  await demo(page);
  await page.goto("/manga/10002");
  const back = page.locator(".yomi-book-back");
  await back.hover();
  await expect(back).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(back).toHaveCSS("color", "rgb(255, 255, 255)");
  // The actions sit over the exposed side of the cover, which can be bright even in dark mode.
  const actions = page.locator(".yomi-book-actions button");
  const { dark } = PALETTES.find(palette => palette.id === "ember")!;
  await expect(actions).toHaveCount(4);
  for (const button of await actions.all()) {
    await button.hover();
    await expect(button).toHaveCSS("background-color", `rgb(${rgb(dark.elevated)})`);
    await expect(button).toHaveCSS("color", `rgb(${rgb(dark.strong)})`);
  }
  await page.emulateMedia({ forcedColors: "active" });
  await expect(page.locator(".folio-art")).toHaveCSS("visibility", "hidden");
  await expect(page.locator(".yomi-manga-cover")).toBeVisible();
  await page.goto("/browse/sources");
  await expect(page.locator(".bookstreet")).toHaveCSS("background-image", "none");
  await expect(page.getByRole("searchbox", { name: "Search titles" })).toBeVisible();
});

test("welcome cards use the Settings landscapes while the large reading room follows the selection", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 680 });
  await page.goto("/library");
  const cards = page.locator(".room-palettes button");
  await expect(cards).toHaveCount(4);
  await page.getByRole("button", { name: "Warm Paper", exact: true }).click();
  for (const { id, name } of PALETTES) {
    const card = page.getByRole("button", { name, exact: true });
    const art = card.locator("svg.prefs-landscape");
    await expect(art).toBeVisible();
    const frame = await card.boundingBox();
    const rect = await art.boundingBox();
    expect(rect!.width).toBeCloseTo(frame!.width - 2, 0);
    expect(rect!.height).toBeGreaterThan(36);
    await card.press("Space");
    await expect(card).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".yomi-welcome-art img:visible")).toHaveAttribute("src", `identity/sanctuary-${id}-day.webp`);
  }
  const gradients = await cards.locator("linearGradient").evaluateAll(items => items.map(item => item.id));
  expect(new Set(gradients).size).toBe(4);
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeInViewport();
});

for (const theme of ["light", "dark"] as const) {
  test(`Try demo preserves the welcome appearance and History accent in ${theme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/library");
    const palette = PALETTES.find(item => item.id === (theme === "light" ? "moonstone" : "ember"))!;
    if (theme === "dark") await page.getByRole("button", { name: "Evening Ink", exact: true }).click();
    else await expect(page.getByRole("button", { name: "Warm Paper" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: palette.name, exact: true }).click();
    await page.getByRole("button", { name: "Try demo · Explore Demo Library" }).click();
    await page.getByRole("link", { name: "History", exact: true }).click();
    const accent = `rgb(${rgb(palette[theme].accent)})`;
    await expect(page.locator(".journal-art em")).toHaveCSS("color", accent);
    await expect(page.locator(".journal-art > span")).toHaveCSS("color", accent);
    await page.reload();
    await expect(page.locator(".journal-art em")).toHaveCSS("color", accent);
  });
}

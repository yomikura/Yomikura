import { test, expect } from "@playwright/test";
import { desktopPreview } from "./fixtures/desktopPreview";
import { translations } from "../../src/locales/translations";
import type english from "../../src/locales/preferences/preferences-en";
import type privacy from "../../src/locales/privacy/privacy-en";

for (const language of Object.keys(translations)) for (const desktop of [false, true]) {
  test("privacy choices and keyboard search · " + language + (desktop ? " desktop" : " web"), async ({ page }, info) => {
    const labels: typeof english = (await import("../../src/locales/preferences/preferences-" + language)).default;
    const copy: typeof privacy = (await import("../../src/locales/privacy/privacy-" + language)).default;
    if (desktop) await desktopPreview(page, 1024, 768, "dark", language);
    else {
      await page.setViewportSize({ width: 1024, height: 768 });
      await page.addInitScript(language => localStorage.setItem("yomikura-settings", JSON.stringify({
        version: 0, state: { mockMode: true, language, themeMode: "light", colorPalette: "forest", reducedMotion: true,
          serverBaseUrl: "http://127.0.0.1:4567", activeProfileId: "default", connectionStatus: "connected" },
      })), language);
    }
    await page.goto("/settings/reader");
    const search = page.locator('input[role="combobox"]');
    await search.fill(labels.curtain);
    await expect(page.getByRole("option").filter({ hasText: labels.curtain })).toHaveCount(1);
    await search.press("Enter");
    const curtain = page.locator("#privacy-curtain");
    await expect(curtain).toBeFocused();
    await expect(curtain).toHaveAccessibleName(labels.curtain);
    await expect(curtain).toHaveAccessibleDescription(copy.curtainHint);
    await expect(page.locator("#privacy-incognito")).toHaveAccessibleDescription(copy.privateHint);
    await expect(page.locator("#tracking-manual")).toBeDisabled();
    await expect(page.locator("#desktop-window-title")).toHaveCount(desktop ? 1 : 0);
    if (["de", "ru", "ja"].includes(language)) await page.screenshot({ path: info.outputPath("privacy-" + language + ".png") });
    await search.fill("privacy curtain");
    await expect(page.getByRole("option").filter({ hasText: labels.curtain })).toHaveCount(1);
    await search.press("Enter");
    await expect(curtain).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await page.locator("#privacy-downloads-only").press("Space");
    await expect(page.locator("#privacy-downloads-only")).toBeChecked();
    // The demo init script seeds a new profile on each document load.
    await page.keyboard.press("Escape");
    await expect(page.locator("#privacy-downloads-only")).toHaveCount(0);
    await page.locator('.yomi-sidebar a[href="/library"]').click();
    const exit = page.locator(".yomi-reading-mode-notice button");
    await expect(exit).toBeVisible();
    if (language !== "en") await expect(exit).not.toHaveAccessibleName("Show all books");
    await exit.press("Enter");
    await expect(exit).toHaveCount(0);
    await expect(page.locator("#main-content")).toBeFocused();
  });
}

test("Desktop privacy explains a rejected update without showing it as active", async ({ page }) => {
  await desktopPreview(page, 1024, 768, "dark", "de");
  const copy = (await import("../../src/locales/privacy/privacy-de")).default;
  await page.goto("/settings/reader");
  await page.evaluate(() => {
    const api = (window as any).__TAURI_INTERNALS__;
    const invoke = api.invoke.bind(api);
    const snapshot = { preferences: { protectContent: false, closeToTray: false, requireUnlock: false },
      canProtectContent: true, canAppLock: true, canCloseToTray: true, locked: false };
    api.invoke = (cmd: string, args: unknown) => {
      if (cmd === "get_desktop_preferences" || cmd === "set_desktop_preferences") return Promise.resolve(snapshot);
      return invoke(cmd, args);
    };
  });
  const search = page.locator('input[role="combobox"]');
  await search.fill("privacy curtain");
  await page.getByRole("option").first().click();
  await expect(page.getByRole("heading", { name: copy.privacyTitle })).toBeVisible();
  const control = page.locator("#desktop-protect");
  await expect(control).toHaveAccessibleDescription(copy.protectHint);
  await control.press("Space");
  await expect(page.getByText(copy.windowUnconfirmed, { exact: true })).toBeVisible();
  await expect(control).not.toBeChecked();
  await expect(control).toBeEnabled();
});

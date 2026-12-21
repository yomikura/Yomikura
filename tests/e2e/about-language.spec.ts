import { test, expect } from "@playwright/test";
import { translations } from "../../src/locales/translations";
import type english from "../../src/locales/about/about-en";
import { desktopPreview } from "./fixtures/desktopPreview";

const previewLabels: Record<string, string> = {
  en: "Preview support report",
  de: "Supportbericht ansehen",
  es: "Ver informe de soporte",
  fr: "Aperçu du rapport d’assistance",
  it: "Anteprima del rapporto di assistenza",
  ja: "サポート用レポートを確認",
  ko: "지원 보고서 미리 보기",
  pt: "Ver relatório de suporte",
  ru: "Просмотреть отчёт для поддержки",
  zh: "预览支持报告",
};

for (const language of Object.keys(translations)) {
  for (const desktop of [false, true]) {
    test("About and support stay local in the demo · " + language + (desktop ? " desktop" : " web"), async ({page}, info) => {
      const copy: typeof english = (await import("../../src/locales/about/about-" + language)).default;
      const preview = previewLabels[language];
      if (desktop) await desktopPreview(page, 1024, 768, "light", language);
      else {
        await page.setViewportSize({width: 1024, height: 768});
        await page.addInitScript(language => localStorage.setItem("yomikura-settings", JSON.stringify({
          version: 0, state: {mockMode:true, language, connectionStatus:"connected", themeMode:"dark"}
        })), language);
      }
      const probes: string[] = [];
      await page.route(url => url.hostname === "api.github.com" || url.pathname === "/api/graphql" || url.pathname === "/api/v1/info", route => {
        probes.push(route.request().method());
        return route.abort();
      });
      await page.goto("/settings/about#support-preview");
      const button = page.getByRole("button", {name:preview, exact:true});
      await expect(button).toBeFocused();
      await expect(page.getByText(copy.demo,{exact:true})).toBeVisible();
      await expect(page.getByText(desktop ? copy.updates : copy.webUpdate, {exact:true})).toBeVisible();
      await expect(page.getByRole("link",{name:copy.bug})).toHaveAttribute("href", "https://github.com/Yumekaz/Yomikura/issues/new?template=bug_report.yml");
      await button.press("Enter");
      const report = page.getByRole("region", {name:copy.report, exact:true});
      await expect(report.getByLabel(copy.contents)).toHaveAttribute("dir","ltr");
      await expect(report.getByLabel(copy.contents)).not.toContainText("127.0.0.1");
      await expect(report.getByRole("button",{name:copy.save})).toBeVisible();
      const close = page.getByRole("button",{name:copy.hideReport, exact:true});
      await expect(close).toBeFocused();
      await expect(report).toContainText(copy.review);
      const credit = page.locator("summary").filter({hasText:copy.credits});
      await close.press("Enter");
      await expect(button).toBeFocused();
      await expect(report).toHaveCount(0);
      await credit.press("Enter");
      await expect(page.getByRole("link",{name:copy.notices})).toHaveAttribute("href", /THIRD_PARTY_NOTICES\.md$/);
      expect(await page.getByRole("navigation",{name:copy.help}).evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      expect(probes).toEqual([]);
      if (["de","ru","ja"].includes(language)) await page.screenshot({path:info.outputPath("help.png")});
    });
  }
}

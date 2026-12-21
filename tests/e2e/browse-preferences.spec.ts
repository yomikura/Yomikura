import {expect,test} from "@playwright/test";
import {desktopPreview} from "./fixtures/desktopPreview";
import {translations} from "../../src/locales/translations";

for(const language of Object.keys(translations)) for (const desktop of [false,true]){
  test("localized browsing controls distinguish filtering from removal · "+language+" desktop="+desktop, async({page},info)=>{
    const copy: typeof import("../../src/locales/preferences/preferences-en").default =
      (await import("../../src/locales/preferences/preferences-"+language)).default;
    if (desktop) await desktopPreview(page,1024,768,"dark",language);
    else {
      await page.setViewportSize({width:1280,height:800});
      await page.addInitScript(language=>localStorage.setItem("yomikura-settings", JSON.stringify({version:0,state:{
        language,mockMode:true,themeMode:"light",colorPalette:"forest"
      }})),language);
    }
    const packages: string[]=[];
    page.on("request", req=>{
      if(req.url().includes("/api/graphql") && /UpdateExtension|InstallExtension|UninstallExtension/.test(req.postData()??"")) packages.push(req.url());
    });
    await page.goto("/settings/appearance");
    const search=page.locator('input[role="combobox"]');
    await search.fill(copy.filterInstalled);
    await page.getByRole("option").filter({hasText:copy.filterInstalled}).click();
    const installed=page.locator("#browse-installed-filter");
    await expect(installed).toBeFocused();
    await expect(installed).toHaveAccessibleName(copy.filterInstalled);
    await expect(installed).toHaveAccessibleDescription(copy.installedHint);
    const show=page.locator("#browse-mature");
    await expect(show).toHaveAccessibleName(copy.matureSources);
    await expect(show).toHaveAccessibleDescription(copy.matureHint);
    await expect(show).not.toBeChecked();
    await installed.press("Space");
    await expect(installed).toBeChecked();
    await expect(show).not.toBeChecked();
    await expect(page.locator("#browse-manage-stores")).toHaveAccessibleName(copy.manageStores);
    await expect(page.locator("#browse-concurrency")).toHaveAccessibleName(copy.concurrency);
    expect(await page.locator(".yomi-settings-content").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    if (["ru","ja","de"].includes(language)) await page.screenshot({path:info.outputPath("browsing-"+language+".png")});
    expect(packages).toEqual([]);
  });
}

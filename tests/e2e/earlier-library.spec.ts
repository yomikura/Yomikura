import { expect, test } from "@playwright/test";
import { installTrackerFixture, trackerFixture } from "./fixtures/tracking";
import { translations } from "../../src/locales/translations";
import type english from "../../src/locales/archive/archive-en";

for (const language of Object.keys(translations)) {
  test("earlier library waits for saved records and retries locally · " + language, async ({page},info) => {
    const copy:typeof english=(await import("../../src/locales/archive/archive-"+language)).default;
    await page.setViewportSize({width:1024,height:768});
    await installTrackerFixture(page,[trackerFixture()]);
    await page.goto("/settings/offline");
    await expect(page.locator("#offline-copies-title")).toBeVisible();
    await page.evaluate(language => {
      const state=JSON.parse(localStorage.getItem("yomikura-settings")!);
      state.state.language=language;
      localStorage.setItem("yomikura-settings",JSON.stringify(state));
    },language);
    await page.reload();
    const summary=page.locator("summary").filter({hasText:copy.title});
    await expect(summary).toBeVisible();
    await expect(page.getByRole("heading",{name:copy.storage,exact:true})).toBeVisible();
    await expect(page.getByRole("button",{name:copy.clearAction,exact:true})).toBeDisabled();
    await expect(page.getByText(copy.emptyLocal,{exact:true})).toBeVisible();
    // Deny only the archive list read. Keep the usual settings store and cache live.
    await page.evaluate(denyChapters=>{
      const getAll=IDBObjectStore.prototype.getAll;
      IDBObjectStore.prototype.getAll=function(...args){
        if (denyChapters ? this.name==="chapters" : this.name==="notes") {
          IDBObjectStore.prototype.getAll=getAll;
          throw new DOMException("test denial","NotAllowedError");
        }
        return getAll.apply(this,args);
      };
    },["en","de","ja","ru","fr"].includes(language));
    await summary.press("Enter");
    const archive=page.locator("details").filter({has:summary});
    const alert=archive.getByRole("alert");
    await expect(alert).toContainText(copy.failed);
    await expect(archive.getByText(copy.empty)).toHaveCount(0);
    await alert.scrollIntoViewIfNeeded();
    if(["de","ja","ru"].includes(language)) await page.screenshot({path:info.outputPath("earlier.png")});
    await alert.getByRole("button").press("Enter");
    await expect(summary).toBeFocused();
    await expect(archive.getByText(copy.empty,{exact:true})).toBeVisible();
    await expect(alert).toHaveCount(0);
    await summary.press("Enter");
    await expect(archive.getByText(copy.empty)).toHaveCount(0);
  });
}

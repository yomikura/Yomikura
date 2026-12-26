import { expect, test } from "@playwright/test";
import { installTrackerFixture, trackerFixture } from "./fixtures/tracking";
import { chooseOption } from "./fixtures/themedSelect";
test.use({ serviceWorkers: "block" });
test("temporary image cleanup has a cancellable scope and confirmed results", async ({ page }) => {
  await installTrackerFixture(page, [trackerFixture()]); const writes: any[] = [];
  await page.route("**/api/graphql", async (route) => { const request = route.request().postDataJSON(); if (request.operationName !== "ClearTemporaryLibraryImages") return route.fallback(); writes.push(request.variables.input); await route.fulfill({ json: { data: { clearCachedImages: request.variables.input } } }); });
  await page.goto("/settings/advanced"); await page.getByRole("button", { name: "Clear temporary library images", exact: true }).click();
  const dialog = page.getByRole("alertdialog", { name: "Clear temporary images?", exact: true }); await expect(dialog).toContainText("Downloaded chapter files and device copies stay saved"); await dialog.getByRole("button", { name: "Cancel", exact: true }).click(); expect(writes).toHaveLength(0);
  await page.getByRole("button", { name: "Clear temporary library images", exact: true }).click(); await page.getByRole("alertdialog").getByRole("button", { name: "Clear temporary images", exact: true }).click(); await expect(page.getByRole("status").filter({ hasText: "Temporary library images cleared" })).toBeVisible(); expect(writes).toEqual([{ clientMutationId: expect.any(String), cachedPages: true, cachedThumbnails: true, downloadedThumbnails: false }]);
});
test("an unconfirmed cover refresh cannot report successful maintenance", async ({ page }) => {
  await installTrackerFixture(page, [trackerFixture()]); await page.route("**/api/graphql", async (route) => { const request = route.request().postDataJSON(); if (request.operationName !== "ClearTemporaryLibraryImages") return route.fallback(); await route.fulfill({ json: { data: { clearCachedImages: { ...request.variables.input, downloadedThumbnails: false } } } }); });
  await page.goto("/settings/advanced"); await page.getByRole("button", { name: "Refresh library covers", exact: true }).click(); await page.getByRole("alertdialog").getByRole("button", { name: "Refresh covers", exact: true }).click(); await expect(page.getByRole("status").filter({ hasText: "couldn’t confirm the cleanup" })).toBeVisible();
});
test("pure black follows dark mode and chapter date choices survive reload", async ({ page }) => {
  await installTrackerFixture(page, [trackerFixture()]); await page.goto("/settings/appearance"); await page.getByRole("checkbox", { name: "Pure black in dark mode", exact: true }).click();
  await expect.poll(() => page.locator("html").evaluate((element) => element.style.getPropertyValue("--ink-950"))).toBe("#000000");
  await chooseOption(page.getByRole("combobox", { name: "Chapter date format", exact: true }), "iso"); await page.reload(); await expect(page.getByRole("combobox", { name: "Chapter date format", exact: true })).toHaveAttribute("data-value", "iso"); await page.goto("/manga/42"); await expect(page.getByText("2026-10-24", { exact: true })).toBeVisible();
});


for(const [language,covers,question,confirm,failed] of [
  ["en", "Refresh library covers", "Refresh library covers?", "Refresh covers", "Your library couldn’t confirm the cleanup. Check the images before retrying."],
  ["de", "Buchcover aktualisieren", "Buchcover aktualisieren?", "Cover aktualisieren", "Bereinigung nicht bestätigt. Prüfe die Bilder vor dem nächsten Versuch."],
  ["es", "Actualizar portadas de la biblioteca", "¿Actualizar portadas?", "Actualizar portadas", "Limpieza sin confirmar. Comprueba las imágenes antes de reintentar."],
  ["fr", "Actualiser les couvertures", "Actualiser les couvertures ?", "Actualiser les couvertures", "Nettoyage non confirmé. Vérifiez les images avant de réessayer."],
  ["it", "Aggiorna copertine", "Aggiornare le copertine?", "Aggiorna copertine", "Pulizia non confermata. Controlla le immagini prima di riprovare."],
  ["ja", "表紙を更新", "表紙を更新しますか？", "表紙を更新", "処理を確認できません。再試行の前に画像を確認してください。"],
  ["ko", "표지 새로 고침", "표지를 새로 고칠까요?", "표지 새로 고침", "정리가 확인되지 않았습니다. 다시 시도하기 전에 이미지를 확인하세요."],
  ["pt", "Atualizar capas da biblioteca", "Atualizar capas?", "Atualizar capas", "Limpeza não confirmada. Confira as imagens antes de tentar de novo."],
  ["ru", "Обновить обложки книг", "Обновить обложки книг?", "Обновить обложки", "Удаление не подтверждено. Проверьте изображения перед повтором."],
  ["zh", "刷新书库封面", "刷新书库封面？", "刷新封面", "清理未确认。重试前请检查图片。"],
]) test("maintenance keeps focus while awaiting a scoped receipt · "+language,async({page},info)=>{
  await page.setViewportSize({width:1024,height:768});
  await installTrackerFixture(page,[trackerFixture()]);
  await page.goto("/library");
  await page.evaluate(language=>{
    const key="yomikura-settings";
    const prefs=JSON.parse(localStorage.getItem(key)!);
    prefs.state.language=language;
    localStorage.setItem(key,JSON.stringify(prefs));
  },language);
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve});
  const writes:unknown[]=[];
  await page.route("**/api/graphql",async route=>{
    const request=route.request().postDataJSON();
    if(request.operationName!=="ClearTemporaryLibraryImages")return route.fallback();
    const input=request.variables.input;
    writes.push(input);
    await pending;
    await route.fulfill({json:{data:{clearCachedImages:{...input,cachedPages:true}}}});
  });
  await page.goto("/settings/advanced");
  const panel=page.locator('section[aria-labelledby="image-maintenance-title"]');
  const action=panel.getByRole("button",{name:covers,exact:true});
  const dialog=page.getByRole("alertdialog",{name:question,exact:true});
  await action.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(action).toBeFocused();
  expect(writes).toHaveLength(0);
  await action.press("Enter");
  try{
    await dialog.getByRole("button",{name:confirm,exact:true}).press("Enter");
    await expect.poll(()=>writes.length).toBe(1);
    await expect(action).toBeFocused();
    await expect(action).toBeDisabled();
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
  }finally{release()}
  await expect(panel.getByRole("status")).toHaveText(failed);
  await expect(panel.getByRole("status")).toBeInViewport({ratio:1});
  await expect(action).toBeFocused();
  await expect(action).toBeEnabled();
  expect(writes).toEqual([{clientMutationId:expect.any(String),cachedPages:false,cachedThumbnails:true,downloadedThumbnails:true}]);
  if(["ru","de","ja"].includes(language))await page.screenshot({path:info.outputPath("maintenance-"+language+".png")});
});

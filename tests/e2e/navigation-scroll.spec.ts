import { goToReaderPage } from "../../scripts/fixtures/reader-controls.mjs";
import { expect, test } from "@playwright/test";
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: {
      mockMode: true, serverBaseUrl: "http://127.0.0.1:4567", connectionStatus: "connected", autoDeleteReadChapters: false, autoDownloadCount: 0
    } }));
  });
});
test("desktop Settings stays local to the current book and returns focus on close", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto("/manga/10001"); await expect(page.getByText("My notes", { exact: false })).toBeVisible();
  const overview = page.locator(".yomi-manga-detail");
  const scrollPosition = () => overview.evaluate(element => element.scrollTop);
  await overview.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect.poll(scrollPosition).toBeGreaterThan(0);
  const position = await scrollPosition();
  const settings = page.getByRole("link", { name: "Settings", exact: true });
  await settings.click();
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect(dialog).toBeInViewport();
  await expect(dialog.getByRole("combobox", { name: "Search settings" })).toBeFocused();
  await expect.poll(scrollPosition).toBe(position);
  await dialog.getByRole("button", { name: "Reader", exact: true }).click();
  await expect(dialog.getByRole("combobox", { name: "Reader background" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(settings).toBeFocused();
  await expect(page.getByRole("heading", { name: "[Demo] The Paper Garden", exact: true })).toHaveCount(1);
  await expect.poll(scrollPosition).toBe(position);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
test("switching settings sections starts at their heading after a long preferences page", async ({ page }) => {
  await page.goto("/settings/reader"); await expect(page.getByRole("combobox", { name: "Reader background", exact: true })).toBeVisible();
  const scroll = () => page.locator(".yomi-settings-content").evaluate(el => el.scrollTop);
  await page.mouse.move(850, 500); await page.mouse.wheel(0, 2200); await expect.poll(scroll).toBeGreaterThan(400);
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  await dialog.getByRole("button", { name: "Appearance", exact: true }).click();
  await expect(dialog.getByRole("heading", {name:"Appearance and theme", exact:true})).toBeInViewport();
  await expect.poll(scroll).toBe(0);
});

test("the book Back control restores the library's active search", async ({ page }) => {
  await page.goto("/library");
  const search = page.getByRole("searchbox", { name: "Search library", exact: true });
  await search.fill("Paper Garden");
  const book = page.locator(".yomi-book").and(page.getByRole("link", { name: "[Demo] The Paper Garden", exact: true }));
  await book.click();
  await page.getByRole("link", { name: "Back to library", exact: true }).click();
  await expect(search).toHaveValue("Paper Garden");
  await expect(book).toBeFocused();
});

test("the book Back control restores a filtered History list", async ({ page }) => {
  await page.goto("/reader/20001");
  await goToReaderPage(page, 2);
  await page.getByRole("link", { name: "Back to manga details", exact: true }).click();
  await page.getByRole("link", { name: "History", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Search reading history", exact: true });
  const book = page.locator(".yomi-history-title").filter({ hasText: "Paper Garden" });
  await search.fill("Paper Garden");
  await book.click();
  await page.getByRole("link", { name: "Back to history", exact: true }).click();
  await expect(search).toHaveValue("Paper Garden");
  await expect(book).toBeFocused();
});

for (const [path, title] of [
  ["/retired/reading-page", "Page not found"],
  ["/manga/10001-old", "Invalid book link"],
  ["/reader/2147483648", "Invalid chapter link"],
]) test(`an obsolete or malformed link can recover from ${path}`, async ({ page }) => {
  await page.goto(path);
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Open library", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
});

test("a failed Reader and unavailable support module still leave a usable Library link",async({page})=>{
  const failed:string[]=[];
  await page.route(/\/(ReaderPage|SupportReport)-[^/]+\.js$/,route=>{
    failed.push(route.request().url());
    return route.abort("failed");
  });
  await page.goto("/reader/20001");
  await expect.poll(()=>failed.some(url=>url.includes("ReaderPage-"))).toBe(true);
  await expect.poll(()=>failed.some(url=>url.includes("SupportReport-"))).toBe(true);
  const recovery=page.getByRole("heading",{name:"We couldn’t open this screen",exact:true});
  await expect(recovery).toBeVisible();
  await expect(page.getByRole("button",{name:"Reload page",exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Open library",exact:true}).press("Enter");
  await expect(page.getByRole("heading",{name:"Library",exact:true})).toBeVisible();
  await expect(recovery).toHaveCount(0);
});

test("recovery keeps diagnostics optional and reloads the same reader only on request", async ({page},info) => {
  let blocked = true;
  let navigations = 0;
  page.on("request",req=>{ if(req.isNavigationRequest() && req.url().endsWith("/reader/20001")) navigations++; });
  await page.route(/\/ReaderPage-[^/]+\.js$/, route=>blocked ? route.abort("failed") : route.continue());
  await page.goto("/reader/20001");
  const reload=page.getByRole("button",{name:"Reload page",exact:true});
  await expect(reload).toBeVisible();
  const preview=page.getByRole("button",{name:"Preview support report",exact:true});
  await preview.press("Enter");
  const contents=page.getByLabel("Report contents",{exact:true});
  await expect(contents).toBeVisible();
  await expect(contents).not.toContainText("127.0.0.1");
  await expect(page.locator("body")).not.toContainText("ReaderPage-");
  await page.screenshot({path:info.outputPath("screen.png")});
  expect(navigations).toBe(1);
  blocked=false;
  await reload.press("Enter");
  await expect(page.locator('[data-reading-surface] img').first()).toHaveCSS("opacity","1");
  await expect(page).toHaveURL(/\/reader\/20001$/);
  expect(navigations).toBe(2);
});

const recoveryLabels = {
  "en": [
    "We couldn’t open this screen",
    "Reload page",
    "Open library"
  ],
  "de": [
    "Diese Ansicht lässt sich nicht öffnen",
    "Seite neu laden",
    "Bibliothek öffnen"
  ],
  "es": [
    "No se pudo abrir la pantalla",
    "Recargar página",
    "Abrir la biblioteca"
  ],
  "fr": [
    "Impossible d’ouvrir cet écran",
    "Recharger la page",
    "Ouvrir la bibliothèque"
  ],
  "it": [
    "Impossibile aprire la schermata",
    "Ricarica la pagina",
    "Apri la libreria"
  ],
  "ja": [
    "この画面を開けませんでした",
    "再読み込み",
    "ライブラリを開く"
  ],
  "ko": [
    "화면을 열 수 없습니다",
    "다시 불러오기",
    "라이브러리 열기"
  ],
  "pt": [
    "Não foi possível abrir a tela",
    "Recarregar página",
    "Abrir biblioteca"
  ],
  "ru": [
    "Не удалось открыть экран",
    "Обновить",
    "Открыть библиотеку"
  ],
  "zh": [
    "无法打开此页面",
    "重新加载",
    "打开书架"
  ]
};
for (const [language,[title,reload,library]] of Object.entries(recoveryLabels)) {
  test("screen recovery without diagnostic assets · "+language, async ({page},info)=>{
    await page.setViewportSize({width:1024,height:768});
    await page.goto("/library");
    await expect(page.locator(".yomi-book").first()).toBeVisible();
    await page.route(/\/(ReaderPage|SupportReport)-[^/]+\.js$/,route=>route.abort("failed"));
    await page.evaluate(lang=>{
      const data=JSON.parse(localStorage.getItem("yomikura-settings")!);
      data.state.language=lang;
      localStorage.setItem("yomikura-settings",JSON.stringify(data));
    },language);
    await page.goto("/reader/20001");
    await expect(page.getByRole("heading",{name:title,exact:true})).toBeVisible();
    await expect(page.getByRole("button",{name:reload,exact:true})).toBeVisible();
    const link=page.getByRole("link",{name:library,exact:true});
    await expect(link).toBeInViewport();
    if(["de","ja","ru"].includes(language))await page.screenshot({path:info.outputPath("recover.png")});
    await link.press("Enter");
    await expect(page.locator(".yomi-book").first()).toBeVisible();
  });
}

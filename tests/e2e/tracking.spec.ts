import { chooseOption } from "./fixtures/themedSelect";
import { chromium, expect, test } from "@playwright/test";
import { mkdtemp } from "node:fs/promises";
import { resolve } from "node:path";
import { inspectReaderSync, finishTrackerChapter, installTrackerFixture, largeRemoteId, progressStatus, readerImage, trackerBackend, trackerFixture, trackingHeads } from "./fixtures/tracking";

test("linking searches one provider and binds the chosen work with its remote ID and privacy", async ({ page }, info) => {
  const state = trackerFixture(); await installTrackerFixture(page, [state]); await page.goto("/manga/42");
  await page.getByRole("button", { name: "Book tracking", exact: true }).click();
  const provider = page.getByRole("region", { name: "First tracker", exact: true });
  await provider.getByRole("button", { name: "Link First tracker", exact: true }).click();
  await provider.getByRole("textbox", { name: "Search tracker works", exact: true }).fill("Exact work");
  await provider.getByRole("button", { name: "Search tracker", exact: true }).click();
  await expect(provider.getByText("Another provider's work", { exact: true })).toHaveCount(0);
  await provider.getByRole("button", { name: /^Chosen work/ }).click();
  await expect(provider.getByRole("checkbox", { name: "Private tracker entry", exact: true })).toBeChecked();
  await provider.getByRole("button", { name: "Link selected work", exact: true }).click();
  await expect(provider.getByText("Linked", { exact: true })).toBeVisible();
  expect(state.searches).toEqual([{ trackerId: 1, query: "Exact work" }]);
  expect(state.bindings).toEqual([{ mangaId: 42, trackerId: 1, remoteId: largeRemoteId, private: true }]); expect(state.trackCalls).toBe(0);
  await page.reload(); await page.getByRole("button", { name: "Book tracking", exact: true }).click(); await expect(provider.getByRole("link", { name: "Chosen work", exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("tracker-binding-verified.png") });
});

test("tracker search dismisses one layer and clears the prior confirmation on a query change", async ({page}) => {
  const state = trackerFixture();
  await installTrackerFixture(page, [state]);
  await page.goto("/manga/42");
  await page.getByRole("button", { name:"Book tracking" }).click();
  const provider = page.getByRole("region", {name:"First tracker"});
  const link = provider.getByRole("button", { name:"Link First tracker" });
  const query = provider.getByRole("textbox", {name:"Search tracker works"});
  await link.click();
  await expect(query).toBeFocused();
  await expect(link).toHaveCount(0);
  await query.fill("Exact work");
  await query.press("Enter");
  await provider.getByRole("button", {name:/^Chosen work/}).click();
  const confirm = provider.getByRole("button", {name:"Link selected work"});
  await expect(confirm).toBeEnabled();
  await query.fill("Other title");
  await expect(confirm).toHaveCount(0);
  await expect(provider.getByRole("button", {name:/^Chosen work/})).toHaveCount(0);
  await query.press("Escape");
  await expect(link).toBeFocused();
  await link.press("Enter");
  await provider.getByRole("button", {name:"Cancel"}).click();
  await expect(link).toBeFocused();
  expect(state.searches).toHaveLength(1);
  expect(state.bindings).toEqual([]);
});

test("manual tracker editing preserves zero and fractions and unlinking retains the remote entry", async ({ page }) => {
  const state = trackerFixture({ linked: true }); await installTrackerFixture(page, [state]); await page.goto("/manga/42");
  await page.getByRole("button", { name: "Book tracking", exact: true }).click();
  const provider = page.getByRole("region", { name: "First tracker", exact: true });
  await provider.getByRole("button", { name: "Edit", exact: true }).click();
  await chooseOption(provider.getByRole("combobox", { name: "Tracker score", exact: true }), "0");
  await provider.getByRole("spinbutton", { name: "Chapters read", exact: true }).fill("2.5");
  await provider.getByRole("checkbox", { name: "Private tracker entry", exact: true }).check();
  await provider.getByRole("button", { name: "Save tracker changes", exact: true }).click();
  await expect(provider.getByText("2.5 / 10", { exact: true })).toBeVisible();
  expect(state.edits).toEqual([{ recordId: 501, scoreString: "0", lastChapterRead: 2.5, private: true }]);
  expect(state.records[0]).toMatchObject({ score: 0, private: true, lastChapterRead: 2.5 });
  await provider.getByRole("button", { name: "Unlink First tracker", exact: true }).click();
  await expect(provider.getByRole("button", { name: "Link First tracker", exact: true })).toBeVisible();
  expect(state.unbindings).toEqual([{ recordId: 501, deleteRemoteTrack: false }]); expect(state.remote.get(501)).toBe(2.5);
});

test("a server-ignored tracker edit remains an error with its form available", async ({ page }) => {
  const state = trackerFixture({ linked: true }); state.ignoreEdits = true; await installTrackerFixture(page, [state]); await page.goto("/manga/42");
  await page.getByRole("button", { name: "Book tracking", exact: true }).click();
  const provider = page.getByRole("region", { name: "First tracker", exact: true }); await provider.getByRole("button", { name: "Edit", exact: true }).click();
  await chooseOption(provider.getByRole("combobox", { name: "Tracker score", exact: true }), "0");
  await provider.getByRole("button", { name: "Save tracker changes", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("not confirmed");
  await expect(provider.getByRole("button", { name: "Save tracker changes", exact: true })).toBeVisible(); expect(state.records[0].score).toBe(9);
});

test("acknowledged reader completion synchronizes once and rereading does not duplicate it", async ({ page }) => {
  const state = trackerFixture({ linked: true }); await installTrackerFixture(page, [state]); await finishTrackerChapter(page);
  await expect.poll(() => state.remote.get(501)).toBe(1); await expect(progressStatus(page)).toHaveCount(0); expect(state.trackCalls).toBe(1);
  await page.keyboard.press("ArrowLeft"); await expect(readerImage(page, 1)).toHaveCSS("opacity", "1");
  await expect.poll(() => state.chapter.lastPageRead).toBe(0); expect(state.trackCalls).toBe(1);
  expect((await trackingHeads(page))[0]).toMatchObject({ patch: { isRead: true }, trackingAcknowledgedSequence: expect.any(Number) });
});

test("HTTP success with stale provider progress retains a retry while reading remains saved", async ({ page }, info) => {
  const state = trackerFixture({ linked: true, failure: true }); await installTrackerFixture(page, [state]); await finishTrackerChapter(page);
  await inspectReaderSync(page);
  await expect(progressStatus(page)).toContainText("Tracker sync pending");
  await expect(progressStatus(page)).toContainText("not confirmed"); expect(state.chapter.isRead).toBe(true); expect(state.remote.get(501)).toBe(0);
  expect((await trackingHeads(page))[0].trackingAttempts).toBeGreaterThan(0);
  await page.screenshot({ path: info.outputPath("tracker-retry-reading-saved.png") });
  state.failure = false; await progressStatus(page).getByRole("button", { name: "Retry sync", exact: true }).click();
  await expect(progressStatus(page)).toHaveCount(0); expect(state.remote.get(501)).toBe(1);
});

test("expired tracker authentication retains completion without claiming external success", async ({ page }) => {
  const state = trackerFixture({ linked: true, expired: true }); await installTrackerFixture(page, [state]); await finishTrackerChapter(page);
  await inspectReaderSync(page);
  await expect(progressStatus(page)).toContainText("Sign in"); expect(state.trackCalls).toBe(0); expect(state.chapter.isRead).toBe(true);
  state.providers[0].isTokenExpired = false; await progressStatus(page).getByRole("button", { name: "Retry sync", exact: true }).click();
  await expect(progressStatus(page)).toHaveCount(0); expect(state.remote.get(501)).toBe(1);
});

for (const number of [2.5, 0, -1]) test(`automatic tracking handles chapter number ${number} without inventing progress`, async ({ page }) => {
  const state = trackerFixture({ linked: true, number }); await installTrackerFixture(page, [state]); await finishTrackerChapter(page);
  await expect.poll(() => state.chapter.isRead).toBe(true); await expect(progressStatus(page)).toHaveCount(0);
  expect(state.remote.get(501)).toBe(number > 0 ? number : 0); expect(state.trackCalls).toBe(number > 0 ? 1 : 0);
});

test("pending tracker synchronization survives a full Chrome restart", async ({}, info) => {
  const profile = await mkdtemp(resolve(".cache/tracker-profile-")); const state = trackerFixture({ linked: true, failure: true });
  const launch = () => chromium.launchPersistentContext(profile, { headless: true, baseURL: info.project.use.baseURL, serviceWorkers: "block", executablePath: process.platform === "win32" ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" : undefined });
  let context = await launch();
  try {
    let page = context.pages()[0]; await installTrackerFixture(page, [state]); await finishTrackerChapter(page);
    await inspectReaderSync(page);
    await expect(progressStatus(page)).toContainText("not confirmed"); await context.close();
    context = await launch(); page = context.pages()[0]; await installTrackerFixture(page, [state]); await page.goto("/manga/42");
    await expect(progressStatus(page)).toContainText("Tracker sync pending");
    expect((await trackingHeads(page))[0].patch.isRead).toBe(true);
    state.failure = false; await progressStatus(page).getByRole("button", { name: "Retry sync", exact: true }).click();
    await expect(progressStatus(page)).toHaveCount(0); expect(state.remote.get(501)).toBe(1);
    const calls = state.trackCalls; await page.reload(); await expect(page.getByRole("heading", { name: state.title, exact: true })).toBeVisible();
    await expect(progressStatus(page)).toHaveCount(0); expect(state.trackCalls).toBe(calls);
  } finally { await context.close(); }
});

test("overlapping backend IDs retain separate tracker retries through profile switching", async ({ page }) => {
  const first = trackerFixture({ linked: true, failure: true }); const second = trackerFixture({ linked: true, backend: "http://127.0.0.1:45678", title: "Second tracker fixture" });
  await installTrackerFixture(page, [first, second]); await finishTrackerChapter(page); await inspectReaderSync(page); await expect(progressStatus(page)).toContainText("not confirmed");
  await page.goto("/settings/reader"); await chooseOption(page.getByRole("combobox", { name: "Server profile", exact: true }), "second");
  await finishTrackerChapter(page); await expect.poll(() => second.remote.get(501)).toBe(1); await expect(progressStatus(page)).toHaveCount(0);
  expect(first.remote.get(501)).toBe(0);
  await page.goto("/settings/reader"); await chooseOption(page.getByRole("combobox", { name: "Server profile", exact: true }), "first");
  await expect(progressStatus(page)).toContainText("Tracker sync pending"); first.failure = false;
  await progressStatus(page).getByRole("button", { name: "Retry sync", exact: true }).click(); await expect(progressStatus(page)).toHaveCount(0);
  expect(first.remote.get(501)).toBe(1); expect(second.remote.get(501)).toBe(1);
});

test("a manual tracker position edit wins over an earlier delayed reading acknowledgement", async ({ page }) => {
  const state = trackerFixture({ linked: true, remote: 3 }); state.holdCompletion = true; await installTrackerFixture(page, [state]);
  try {
    await finishTrackerChapter(page); await expect.poll(() => state.held).toBe(true);
    await page.getByRole("link", { name: "Back to manga details", exact: true }).click();
    await page.getByRole("button", { name: "Book tracking", exact: true }).click();
    const provider = page.getByRole("region", { name: "First tracker", exact: true });
    await provider.getByRole("button", { name: "Edit", exact: true }).click(); await provider.getByRole("spinbutton", { name: "Chapters read", exact: true }).fill("0");
    await provider.getByRole("button", { name: "Save tracker changes", exact: true }).click();
    await expect(provider.getByText("0 / 10", { exact: true })).toBeVisible();
    state.releaseCompletion!();
    await expect(progressStatus(page)).toHaveCount(0); expect(state.remote.get(501)).toBe(0); expect(state.trackCalls).toBe(0);
    expect((await trackingHeads(page))[0].trackingCancelledThrough).toBeGreaterThan(0);
  } finally { state.releaseCompletion?.(); }
});

test("tracker edit Escape leaves the book dialog open and returns to Edit",async({page})=>{
  const state=trackerFixture({linked:true});
  await installTrackerFixture(page,[state]);
  await page.goto("/manga/42");
  await page.getByRole("button",{name:"Book tracking"}).click();
  const provider=page.getByRole("region",{name:"First tracker"});
  const edit=provider.getByRole("button",{name:"Edit",exact:true});
  await edit.click();
  const chapters=provider.getByRole("spinbutton",{name:"Chapters read"});
  await chapters.fill("3.5");
  await chapters.press("Escape");
  await expect(edit).toBeFocused();
  expect(state.edits).toEqual([]);
});

test("tracker search keeps Escape available while the provider is still searching",async({page})=>{
  const state=trackerFixture();
  await installTrackerFixture(page,[state]);
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve});
  let searches=0;
  await page.route("**/api/graphql",async route=>{
    if(route.request().postDataJSON()?.operationName==="SearchTracker"){searches++;await pending}
    await route.fallback();
  });
  await page.goto("/manga/42");
  await page.getByRole("button",{name:"Book tracking"}).click();
  const provider=page.getByRole("region",{name:"First tracker"});
  const link=provider.getByRole("button",{name:"Link First tracker"});
  await link.click();
  const query=provider.getByRole("textbox",{name:"Search tracker works"});
  try {
    await query.press("Enter");
    await expect.poll(()=>searches).toBe(1);
    await page.keyboard.press("Enter");
    await expect(query).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(link).toBeFocused();
  } finally { release() }
  await expect.poll(()=>state.searches.length).toBe(1);
  await expect(provider.getByRole("button",{name:/^Chosen work/})).toHaveCount(0);
  expect(searches).toBe(1);
  expect(state.bindings).toEqual([]);
});

for (const [language, title, edit, link, search, save] of [
  ["en","Book tracking","Edit","Link","Search tracker works","Save tracker changes"],
  ["de","Buchtracking","Bearbeiten","Verknüpfen","Titel im Dienst suchen","Änderungen speichern"],
  ["es","Seguimiento del libro","Editar","Vincular","Buscar un título en el servicio","Guardar cambios"],
  ["fr","Suivi du livre","Modifier","Associer","Chercher un titre dans le service","Enregistrer"],
  ["it","Monitoraggio libro","Modifica","Collega","Cerca un titolo nel servizio","Salva modifiche"],
  ["pt","Acompanhamento do livro","Editar","Vincular","Buscar um título no serviço","Salvar alterações"],
  ["ru","Отслеживание книги","Изменить","Связать","Найти книгу в сервисе","Сохранить изменения"],
  ["ja","本の記録","編集","連携","サービスで作品を検索","変更を保存"],
  ["ko","책 기록 동기화","편집","연결","서비스에서 작품 검색","변경 사항 저장"],
  ["zh","书籍追踪","编辑","关联","在服务中搜索作品","保存更改"],
]) test("localized tracking keeps the selected provider and cancels without writes · "+language,async({page},info)=>{
  await page.setViewportSize({width:1024,height:768});
  const state=trackerFixture({linked:true});
  await installTrackerFixture(page,[state]);
  await page.goto("/settings/appearance");
  await chooseOption(page.locator("#appearance-language"),language);
  await expect(page.locator("html")).toHaveAttribute("lang",language);
  await page.goto("/manga/42");
  const trigger=page.getByRole("button",{name:title,exact:true});
  await expect(trigger).toBeVisible();
  const packs=()=>page.evaluate(()=>performance.getEntriesByType("resource")
    .flatMap(e=>e.name.match(/\/tracker-([a-z]{2})-[\w-]+\.js$/)?.[1]??[]));
  expect(await packs()).toEqual([]);
  await trigger.click();
  const first=page.getByRole("region",{name:"First tracker"});
  const second=page.getByRole("region",{name:"Second tracker"});
  const editor=first.getByRole("button",{name:edit,exact:true});
  await editor.click();
  await expect(first.getByRole("combobox").first()).toBeFocused();
  await expect(first.getByRole("button",{name:save,exact:true})).toBeVisible();
  await expect(first.getByRole("spinbutton")).toHaveValue("0");
  await first.getByRole("spinbutton").fill("2.5");
  await page.keyboard.press("Escape");
  await expect(editor).toBeFocused();
  const start=second.getByRole("button",{name:link+" Second tracker",exact:true});
  await start.click();
  const query=second.getByRole("textbox",{name:search,exact:true});
  await query.fill("كتاب");
  await expect(query).toHaveCSS("direction","rtl");
  await query.press("Enter");
  await second.getByRole("button",{name:/^Chosen work/}).click();
  expect(await packs()).toEqual(language==="en"?[]:[language]);
  expect(await page.getByRole("dialog").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  if(["de","ru","ja"].includes(language))await page.screenshot({path:info.outputPath("tracker-"+language+".png")});
  await page.keyboard.press("Escape");
  await expect(start).toBeFocused();
  expect(state.searches).toEqual([{trackerId:2,query:"كتاب"}]);
  expect([...state.edits,...state.bindings,...state.unbindings]).toEqual([]);
});

test("a failed tracker search refresh cannot offer the previous work for linking",async({page})=>{
  const state=trackerFixture();
  await installTrackerFixture(page,[state]);
  let fail=false;
  await page.route("**/api/graphql",route=>{
    if(fail && route.request().postDataJSON()?.operationName==="SearchTracker")
      return route.fulfill({json:{errors:[{message:"private-provider-diagnostic"}]}});
    return route.fallback();
  });
  await page.goto("/manga/42");
  await page.getByRole("button",{name:"Book tracking"}).click();
  const provider=page.getByRole("region",{name:"First tracker"});
  await provider.getByRole("button",{name:"Link First tracker"}).click();
  const query=provider.getByRole("textbox",{name:"Search tracker works"});
  const work=provider.getByRole("button",{name:/^Chosen work/});
  await query.press("Enter");
  await work.click();
  fail=true;
  await query.press("Enter");
  await expect(provider.getByRole("alert")).toContainText("Search failed");
  await expect(provider).not.toContainText("private-provider-diagnostic");
  await expect(work).toHaveCount(0);
  await expect(provider.getByRole("button",{name:"Link selected work"})).toHaveCount(0);
  fail=false;
  await query.press("Enter");
  await expect(work).toBeEnabled();
  await expect(provider.getByRole("alert")).toHaveCount(0);
  expect(state.bindings).toEqual([]);
});

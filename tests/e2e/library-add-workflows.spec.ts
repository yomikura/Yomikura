import { desktopPreview } from "./fixtures/desktopPreview";
import { translations } from "../../src/locales/translations";
import type english from "../../src/locales/collections/collections-en";
import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";

const backend = "http://127.0.0.1:45678";
async function fixture(page: Page, duplicate = true, appearance: { language?: string; themeMode?: "light" | "dark"; colorPalette?: string; withDefault?: boolean } = {}) {
  const chapter = (id: number, mangaId: number, number: number) => ({ id, mangaId, name: `Chapter ${number}`, chapterNumber: number, sourceOrder: number, pageCount: 10, lastPageRead: 0, isRead: number === 1, isBookmarked: false, isDownloaded: false });
  const titles = new Map([
    [1, { id: 1, title: duplicate ? "The Shepherd Wizard" : "Another story", inLibrary: true, sourceId: "original", categories: [5], chapters: [chapter(101, 1, 1), chapter(102, 1, 2)] }],
    [2, { id: 2, title: "The Shepherd Wizard", inLibrary: false, sourceId: "alternate", categories: [] as number[], chapters: [chapter(201, 2, 1), chapter(202, 2, 2)] }],
  ]);
  const collections = [{ id: 0, name: "Default", order: 0 }, { id: 5, name: "Weekend reading", order: 1 }, { id: 7, name: "Favorites", order: 2, default: !!appearance.withDefault }];
  const mutations: string[] = [];
  const categoryWrites: string[] = [];
  await page.addInitScript(({ backend, appearance }) => localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { serverBaseUrl: backend, mockMode: false, connectionStatus: "connected", autoDownloadCount: 0, ...appearance } })), { backend, appearance });
  await page.route("**/api/graphql", async (route) => {
    if (new URL(route.request().url()).origin !== backend) return route.abort("connectionrefused");
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    const id = variables.id ?? variables.input?.id ?? variables.input?.mangaId;
    const record = titles.get(Number(id));
    if (["CreateCategory", "DeleteCategory", "UpdateCategory", "UpdateCategoryOrder"].includes(name)) categoryWrites.push(name);
    let data: unknown;
    if (name === "GetHistory") {
      const manga = titles.get(2)!;
      data = { chapters: { pageInfo: { hasNextPage: false }, nodes: manga.chapters.map((chapter, index) => ({ ...chapter, isRead: false, lastPageRead: index + 1, lastReadAt: String(Date.now() - (1 - index) * 1000), manga: { id: 2, title: manga.title, thumbnailUrl: "/placeholder-cover.svg" } })) } };
    } else if (name === "GetLibrary") data = { mangas: { totalCount: [...titles.values()].filter((entry) => entry.inLibrary).length, pageInfo: { hasNextPage: false }, nodes: [...titles.values()].filter((entry) => entry.inLibrary).map((entry) => ({ ...entry, chapters: { totalCount: entry.chapters.length }, categories: { nodes: entry.categories.map((id) => ({ id })) }, thumbnailUrl: "/placeholder-cover.svg", downloadCount: 0, unreadCount: 1 })) } };
    else if (name === "GetMangaDetails") { const base = await mockSdk.GetMangaDetails({ id: 10001 }); data = { manga: { ...base.manga, ...record, thumbnailUrl: "/placeholder-cover.svg", source: { name: record?.sourceId === "original" ? "Original source" : "Alternate source" }, categories: { nodes: record!.categories.map((id) => ({ id })) }, chapters: { nodes: record!.chapters } } }; }
    else if (name === "GetMigrationManga") data = { manga: { ...record, categories: { nodes: record!.categories.map((id) => ({ id })) } } };
    else if (name === "GetSources") data = { sources: { totalCount: 2, pageInfo: { hasNextPage: false }, nodes: [{ id: "original", name: "Original source", lang: "en", extension: { isInstalled: true } }, { id: "alternate", name: "Alternate source", lang: "en", extension: { isInstalled: true } }] } };
    else if (name === "GetCategories") data = { categories: { nodes: collections } };
    else if (name === "CreateCategory") {
      const category = {id: 8, name: variables.input.name, order: 3};
      collections.push(category);
      data = { createCategory: { category } };
    }
    else if (name === "FetchChapters") data = { fetchChapters: { chapters: record!.chapters } };
    else if (name === "RefreshMigrationTarget") data = { fetchMangaAndChapters: { manga: { id }, chapters: record!.chapters } };
    else if (name === "GetMigrationChapters") { const entry = titles.get(variables.mangaId)!; data = { chapters: { totalCount: entry.chapters.length, pageInfo: { hasNextPage: false }, nodes: entry.chapters } }; }
    else if (name === "ToggleMangaLibrary") { record!.inLibrary = variables.input.patch.inLibrary; mutations.push(`library:${id}:${record!.inLibrary}`); data = { updateManga: { manga: { id, inLibrary: record!.inLibrary } } }; }
    else if (name === "UpdateMangaCategories") { record!.categories = variables.input.patch.addToCategories; mutations.push(`categories:${id}`); data = { updateManga: { manga: { id } } }; }
    else { const method = (mockSdk as unknown as Record<string, (args: unknown) => Promise<unknown>>)[name]; data = method ? await method(variables) : { __typename: "Query" }; }
    await route.fulfill({ json: { data } });
  });
  return { titles, mutations, categoryWrites };
}

test("compact light history includes a non-library comic once and exposes its heart and category assignment", async ({ page }, info) => {
  await page.setViewportSize({ width: 430, height: 844 });
  const data = await fixture(page, false, { themeMode: "light", colorPalette: "moonstone" });
  await page.goto("/history");
  await expect(page.locator("html")).toHaveClass(/light-theme/);
  await expect(page.locator(".yomi-history-row")).toHaveCount(1);
  await expect(page.getByText("Chapter 2", { exact: true })).toBeVisible();
  const heart = page.getByRole("button", { name: "Add The Shepherd Wizard to library", exact: true });
  await expect(heart).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await heart.click();
  const dialog = page.getByRole("dialog", { name: "Add to library", exact: true });
  const weekend = dialog.getByRole("checkbox", { name: "Weekend reading", exact: true });
  await weekend.check();
  await dialog.getByRole("button", { name: "Manage categories" }).click();
  await page.getByRole("button", { name: "Close category manager" }).click();
  await expect(weekend).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: info.outputPath("history-heart-categories-light-430.png") });
  await dialog.getByRole("button", { name: "Save to library", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add The Shepherd Wizard to library", exact: true })).toHaveCount(0);
  expect(data.titles.get(2)!.inLibrary).toBe(true);
  expect(data.titles.get(2)!.categories).toEqual([5]);
});

test("adding an alternate source warns before changing membership and Add anyway selects categories", async ({ page },info) => {
  const data = await fixture(page);
  await page.goto("/manga/2");
  await page.getByRole("button", { name: "Add to Library", exact: true }).click();
  const duplicates = page.getByRole("dialog", { name: "Possible duplicates", exact: true });
  await expect(duplicates.getByText("Original source", { exact: true })).toBeVisible();
  await expect.poll(()=>duplicates.locator("article img").evaluate((n:HTMLImageElement)=>n.naturalWidth)).toBeGreaterThan(0);
  await page.screenshot({path:info.outputPath("editions.png"),animations:"disabled"});
  await expect(duplicates.getByRole("link", { name: "Show entry", exact: true })).toHaveAttribute("href", "/manga/1");
  expect(data.mutations).toEqual([]);
  await duplicates.getByRole("button", { name: "Add anyway", exact: true }).click();
  const categories = page.getByRole("dialog", { name: "Add to library", exact: true });
  await categories.getByRole("checkbox", { name: "Favorites", exact: true }).check();
  await categories.getByRole("button", { name: "Save to library", exact: true }).click();
  await expect(categories).toHaveCount(0);
  expect(data.titles.get(1)!.inLibrary).toBe(true);
  expect(data.titles.get(2)!.inLibrary).toBe(true);
  expect(data.titles.get(2)!.categories).toEqual([7]);
});

test("a duplicate can open Copy or Migrate with chapter/category choices without writing on cancellation", async ({ page }) => {
  const data = await fixture(page);
  await page.goto("/manga/2");
  const open = page.getByRole("button", { name: "Add to Library", exact: true });
  await open.click();
  await page.getByRole("button", { name: "Copy", exact: true }).press("Enter");
  await page.getByRole("button", { name: "Back to editions" }).press("Enter");
  const picker = page.getByRole("dialog", { name: "Possible duplicates" });
  await expect(picker.getByRole("button",{name:"Close add to library"})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  for (const action of ["Copy", "Migrate"]) {
    await page.getByRole("button", { name: "Add to Library", exact: true }).click();
    await page.getByRole("dialog", { name: "Possible duplicates", exact: true }).getByRole("button", { name: action, exact: true }).click();
    const review = page.getByRole("dialog", { name: "Source migration", exact: true });
    await expect(review.getByRole("heading", { name: /^Review:/ })).toBeVisible();
    await expect(review.getByRole("checkbox", { name: "Chapters", exact: true })).toBeChecked();
    await expect(review.getByRole("checkbox", { name: "Categories", exact: true })).toBeChecked();
    if (action === "Migrate") await expect(review.getByRole("checkbox", { name: "Replace original in library", exact: true })).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(review).toHaveCount(0);
  }
  expect(data.mutations).toEqual([]);
});

test("a collection created while adding a book retains the earlier draft until Save", async ({page}) => {
  const data = await fixture(page, false);
  await page.setViewportSize({width: 320, height: 700});
  await page.goto("/manga/2");
  await page.getByRole("button", {name:"Add to Library",exact:true}).click();
  await page.getByLabel("Weekend reading").check();
  await page.getByRole("button",{name:"Manage categories"}).click();
  await page.getByLabel("New category name").fill("Test collection");
  await page.getByRole("button",{name:"Add",exact:true}).click();
  await expect(page.getByRole("button",{name:"Rename category Test collection"})).toBeVisible();
  await page.getByRole("button",{name:"Close category manager"}).click();
  await expect(page.getByLabel("Weekend reading")).toBeChecked();
  await page.getByLabel("Test collection").check();
  expect(data.mutations).toEqual([]);
  await page.getByRole("button",{name:"Save to library"}).click();
  await expect.poll(()=>data.titles.get(2)?.categories).toEqual([5,8]);
});

test("default collection is suggested without silently adding the book", async ({page}) => {
  const data = await fixture(page, false, {withDefault:true});
  await page.goto("/manga/2");
  await page.getByRole("button", {name:"Add to Library",exact:true}).click();
  await expect(page.getByRole("checkbox", { name:/Favorites/ })).toBeChecked();
  await page.getByRole("button", {name:"Cancel",exact:true}).click();
  expect(data.mutations).toEqual([]);
});

for (const language of Object.keys(translations)) for (const desktop of [false,true]) {
  test("add and manage collections without losing choices · " + language + (desktop ? " desktop" : " web"), async ({page}, info) => {
    const copy: typeof english = (await import("../../src/locales/collections/collections-" + language)).default;
    if (desktop) await desktopPreview(page, 1024, 768, "dark", language);
    else await page.setViewportSize({width:1280,height:800});
    const state = await fixture(page,true,{ language, themeMode: desktop ? "dark" : "light", colorPalette:desktop ? "ember" : "forest" });
    await page.goto("/manga/2");
    const add = page.getByRole("button", { name: language === "en" ? "Add to Library" : copy.title, exact:true });
    await add.click();
    const duplicates = page.getByRole("dialog", {name:copy.duplicates, exact:true});
    await expect(duplicates.getByRole("article")).toHaveCount(1);
    expect(await duplicates.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await expect(duplicates.getByRole("link",{name:copy.entry,exact:true})).toHaveAttribute("href","/manga/1");
    if (["de","ru","ja"].includes(language)) await page.screenshot({ path: info.outputPath("duplicates-"+language+".png") });
    await duplicates.getByRole("button",{name:copy.anyway,exact:true}).press("Enter");
    const panel = page.getByRole("dialog", {name:copy.title,exact:true});
    const collection = panel.getByRole("checkbox",{name:"Weekend reading",exact:true});
    await expect(collection).toBeFocused();
    await collection.press("Space");
    await panel.getByRole("button", {name:copy.manage,exact:true}).press("Enter");
    const manager = page.getByRole("dialog", {name:copy.manager,exact:true});
    const create = manager.getByRole("textbox", {name:copy.newName,exact:true});
    await create.fill("جديد");
    await create.evaluate(node => node.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Escape", bubbles: true, cancelable: true, isComposing: true,
    })));
    await expect(create).toHaveValue("جديد");
    const rename = manager.getByRole("button",{name:copy.rename.replace("{name}", "Weekend reading"),exact:true});
    await rename.press("Enter");
    const edit = manager.getByRole("textbox",{name:copy.rename.replace("{name}", "Weekend reading"),exact:true});
    await edit.fill("مساء · 海辺");
    await expect(edit).toHaveCSS("direction","rtl");
    await edit.press("Escape");
    await expect(rename).toBeFocused();
    await expect(create).toHaveValue("جديد");
    await manager.getByRole("button",{name:copy.delete.replace("{name}","Favorites"),exact:true}).press("Enter");
    const prompt = page.getByRole("alertdialog");
    await expect(prompt).toContainText(copy.deleteDetail);
    await page.keyboard.press("Escape");
    await expect(prompt).toHaveCount(0);
    await expect(manager).toBeVisible();
    await manager.getByRole("button", {name:copy.closeManager,exact:true}).click();
    await expect(collection).toBeChecked();
    await expect(panel.getByRole("button", {name:copy.save,exact:true})).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    expect(state.categoryWrites).toEqual([]);
    expect(state.mutations).toEqual([]);
    expect(state.titles.get(1)!.inLibrary).toBe(true);
    expect(state.titles.get(2)!.inLibrary).toBe(false);
  });
}

test("one alternate edition stays one choice when linked to several trackers", async ({ page }) => {
  const data = await fixture(page);
  await page.route("**/api/graphql", async route => {
    const {operationName} = route.request().postDataJSON();
    if (operationName !== "GetLibrary") return route.fallback();
    const book = data.titles.get(1)!;
    const original = { ...book, categories: {nodes:[]}, chapters:{totalCount:2}, thumbnailUrl:"/placeholder-cover.svg",
      trackRecords: {totalCount:2, nodes:[{trackerId:1,remoteId:"22"},{trackerId:2,remoteId:"33"}]} };
    await route.fulfill({json:{data:{mangas:{totalCount:1,nodes:[original],pageInfo:{hasNextPage:false}}}}});
  });
  await page.goto("/manga/2");
  await page.getByRole("button",{name:"Add to Library",exact:true}).click();
  const review = page.getByRole("dialog",{name:"Possible duplicates",exact:true});
  await expect(review.getByRole("article")).toHaveCount(1);
  await expect(review.getByRole("button",{name:"Copy",exact:true})).toHaveCount(1);
  await review.getByRole("button",{name:"Cancel",exact:true}).click();
  expect(data.mutations).toEqual([]);
});

for(const scenario of ["concurrent add","concurrent removal","ignored","replaced","other source","lost response","remove one"]){
  test("editing collections preserves other changes · "+scenario,async({page})=>{
    const {titles,mutations}=await fixture(page,false);
    const book=titles.get(1)!;
    const writes:unknown[]=[];
    await page.route("**/api/graphql",async route=>{
      const payload=route.request().postDataJSON();
      if(payload.operationName!=="UpdateMangaCategories")return route.fallback();
      const patch=payload.variables.input.patch;
      writes.push(patch);
      if(scenario!=="ignored"){
        const before=patch.clearCategories?[]:book.categories;
        book.categories=[...new Set<number>([...before.filter((id:number)=>!patch.removeFromCategories?.includes(id)),...patch.addToCategories])];
      }
      if(scenario==="lost response")return route.abort("failed");
      return route.fulfill({json:{data:{updateMangaCategories:{manga:{id:1}}}}});
    });
    await page.goto("/manga/1");
    const open=page.getByRole("button",{name:"Edit categories",exact:true});
    await open.click();
    const dialog=page.getByRole("dialog",{name:"Edit categories",exact:true});
    await expect(dialog.getByRole("checkbox",{name:"Weekend reading"})).toBeChecked();
    if(scenario==="remove one")await dialog.getByRole("checkbox",{name:"Weekend reading"}).uncheck();
    else await dialog.getByRole("checkbox",{name:"Favorites"}).check();
    if(scenario==="concurrent add"||scenario==="remove one")book.categories.push(9);
    if(scenario==="other source")book.sourceId="different";
    if(scenario==="concurrent removal")book.categories=[];
    if(scenario==="replaced")book.title="Other title";
    await dialog.getByRole("button",{name:"Save",exact:true}).click();
    const changedBook=scenario==="replaced" || scenario==="other source";
    if(scenario==="ignored" || changedBook || scenario==="lost response"){
      await expect(dialog.getByRole("alert")).toBeVisible();
      await expect(dialog.getByRole("checkbox",{name:"Favorites"})).toBeChecked();
      await expect(dialog.getByRole("button",{name:"Save",exact:true})).toBeEnabled();
      if(scenario==="lost response"){
        await dialog.getByRole("button",{name:"Save",exact:true}).click();
        await expect(dialog).toHaveCount(0);
      }
    }else{
      await expect(dialog).toHaveCount(0);
      await expect(open).toBeFocused();
      expect(book.categories).toEqual(scenario==="remove one"?[9]:scenario==="concurrent add"?[5,9,7]:[7]);
    }
    expect(mutations).toEqual([]);
    expect(writes).toEqual(changedBook?[]:scenario==="remove one"?[{addToCategories:[],removeFromCategories:[5]}]:[{addToCategories:[7],removeFromCategories:[]}]);
  });
}

for(const [language,label] of Object.entries({en:"Edit categories",de:"Kategorien bearbeiten",es:"Editar categorías",fr:"Modifier les catégories",it:"Modifica categorie",ja:"カテゴリーを編集",ko:"카테고리 편집",pt:"Editar categorias",ru:"Изменить категории",zh:"编辑分类"}))test("localized membership edit keeps the book selected on cancel · "+language,async({page},info)=>{
  const copy:typeof english=(await import("../../src/locales/collections/collections-"+language)).default;
  const state=await fixture(page,false,{language});
  await page.setViewportSize({width:1024,height:768});
  await page.goto("/manga/1");
  const edit=page.getByRole("button",{name:label,exact:true});
  await edit.press("Enter");
  const dialog=page.getByRole("dialog",{name:label,exact:true});
  const choices=dialog.getByRole("group",{name:copy.editGroup,exact:true});
  await expect(choices.getByRole("checkbox",{name:"Weekend reading"})).toBeChecked();
  await choices.getByRole("checkbox",{name:"Favorites"}).press("Space");
  await expect(dialog.getByRole("button",{name:copy.editSave,exact:true})).toBeEnabled();
  if(["ru","ja","de"].includes(language))await page.screenshot({path:info.outputPath("edit-"+language+".png")});
  await page.keyboard.press("Escape");
  await expect(edit).toBeFocused();
  expect(state.mutations).toEqual([]);
  expect(state.titles.get(1)?.categories).toEqual([5]);
});


for (const language of Object.keys(translations)) test("a lost collection reply keeps choices and never prints server details · "+language,async({page},info)=>{
  const copy: typeof english = (await import("../../src/locales/collections/collections-"+language)).default;
  const data=await fixture(page,false,{language});
  let failed=true,attempts=0;
  await page.route("**/api/graphql",async route=>{
    if(route.request().postDataJSON().operationName==="UpdateMangaCategories"){
      attempts++;
      if(failed)return route.fulfill({json:{errors:[{message:"Internal failure · private-fixture-path · reader@example.invalid"}]}});
    }
    await route.fallback();
  });
  await page.goto("/manga/2");
  await page.getByRole("button",{name:language==="en"?"Add to Library":copy.title,exact:true}).click();
  const panel=page.getByRole("dialog",{name:copy.title,exact:true});
  const choice=panel.getByRole("checkbox",{name:"Weekend reading",exact:true});
  await choice.check();
  const save=panel.getByRole("button",{name:copy.save,exact:true});
  await save.press("Enter");
  await expect(panel.getByRole("alert")).toHaveText(copy.editFailed);
  await expect(panel).not.toContainText(/private-fixture-path|reader@example/);
  await expect(choice).toBeChecked();
  await expect(save).toBeFocused();
  expect(data.mutations).toEqual(["library:2:true"]);
  if(["de","ja","ru"].includes(language))await page.screenshot({path:info.outputPath("membership-"+language+".png")});
  failed=false;
  await save.press("Enter");
  await expect(panel).toHaveCount(0);
  expect(attempts).toBe(2);
  expect(data.mutations).toEqual(["library:2:true","categories:2"]);
  expect(data.titles.get(2)?.categories).toEqual([5]);
});

import { desktopPreview } from "./fixtures/desktopPreview";
import { translations } from "../../src/locales/translations";
import type english from "../../src/locales/migration/migration-en";
import { chooseOption } from "./fixtures/themedSelect";
import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";

const backend = "http://127.0.0.1:45677";
const chapter = (id: number, mangaId: number, number: number, state = {}) => ({ id, mangaId, url:"/chapter/"+id, name: number === 1 ? "Chapter One" : "Chapter Two", chapterNumber: number, sourceOrder: number, pageCount: 10,lastReadAt:"0",
  isRead: false, isBookmarked: false, lastPageRead: 0, isDownloaded: false, uploadDate: "2026-10-23T10:00:00Z", scanlator: "Fixture", ...state });

test("duplicate scans reach titles beyond the first thousand library entries", async ({ page }) => {
  await fixture(page);
  const items = Array.from({ length: 1002 }, (_, index) => ({
    id: index + 1, title: index < 1000 ? `Ordinary fixture ${index + 1}` : "Late duplicate",
    thumbnailUrl: null, sourceId: String(index % 2), categories: { nodes: [] },
  }));
  const pages = new Set<number>();
  await page.route(backend + "/api/graphql", async (route) => {
    const { operationName, variables } = route.request().postDataJSON();
    if (operationName !== "GetLibrary") return route.fallback();
    const start = Number(variables.after ?? 0);
    const end = Math.min(start + variables.first, items.length);
    pages.add(start);
    await route.fulfill({ json: { data: { mangas: {
      totalCount: items.length, nodes: items.slice(start, end),
      pageInfo: { hasNextPage: end < items.length, endCursor: String(end) },
    } } } });
  });
  await page.goto("/settings/advanced");
  await expect(page.getByRole("heading", { name: "Title: “Late duplicate”", exact: true })).toBeVisible();
  expect([...pages]).toEqual([0, 250, 500, 750, 1000]);
});

async function fixture(page: Page, options: { language?: string; tracker?:boolean; layout?:boolean; empty?: boolean; ambiguous?: boolean; changedPages?: boolean; fail?: boolean; duplicates?: boolean; notes?: boolean } = {}) {
  const titles = new Map([
    [1, { id: 1, title: "Migration fixture", inLibrary: true, sourceId: "fixture-source", categories: [5], chapters: [chapter(101, 1, 1, { isRead: true }), chapter(102, 1, 2, { isBookmarked: true, lastPageRead: 3 })] }],
    [2, { id: 2, title: options.duplicates ? "Migration fixture" : "Migration destination", inLibrary: !!options.duplicates, sourceId: "fixture-source", categories: [8], chapters: options.empty ? [] : [chapter(201, 2, 1, options.ambiguous ? { name: "Release A" } : {}), chapter(202, 2, 2, { pageCount: options.changedPages ? 20 : 10 })] }],
  ]);
  if (options.ambiguous) titles.get(2)!.chapters.push(chapter(203, 2, 1, { name: "Release B" }));
  const events: string[] = [];
  const notes = new Map<number, string>(options.notes ? [[1, "Original thought"], [2, "Destination thought"]] : []);
  const revisions = new Map<number, { key: string; value: string }[]>();
  const pagination: { mangaId: number; after?: string }[] = [];
  let failing = !!options.fail;
  await page.addInitScript(({ backend,layout,language }) => {
    if (language || !localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { language: language ?? "en", serverBaseUrl: backend, mockMode: false, connectionStatus: "connected", autoDownloadCount: 0, mangaSettingsOverrides:layout?{[JSON.stringify([JSON.stringify(["live",backend]),"1"])]:{readerMode:"RTL",autoDownloadCount:5,savedFor:"11111111-1111-4111-8111-111111111111"}}:{} } }));
  }, { backend,layout:options.layout,language:options.language });
  await page.route("**/api/graphql", async (route) => {
    if (new URL(route.request().url()).origin !== backend) return route.abort("connectionrefused");
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    const id = variables.id ?? variables.input?.id ?? variables.input?.mangaId;
    let data: unknown;
    if(name==="ProgressUpdateCapability") data={__type:{inputFields:[{name:"expectedProgress"}]}};
    else if (name === "GetMangaNotes") {
      data = { manga: { id, meta: [...(options.notes ? [{ key: "yomikura.notes.v1", value: id === 1 ? "Original thought" : "Destination thought" }] : []), ...(revisions.get(id) ?? [])] } };
    } else if (name === "SaveBookNoteRevision") {
      const { mangaIds: [mangaId], metas } = variables.input.items[0];
      revisions.set(mangaId, [...(revisions.get(mangaId) ?? []), ...metas]);
      notes.set(mangaId, JSON.parse(metas[0].value).text);
      events.push(`notes:${mangaId}`);
      data = { setMangaMetas: { metas: metas.map((row: { key: string; value: string }) => ({ mangaId, ...row })) } };
    }
    else if (name === "GetMangaDetails") {
      const base = await mockSdk.GetMangaDetails({ id }); const value = titles.get(id)!;
      data = { manga: { ...base.manga, id, sourceId:value.sourceId, title: value.title, inLibrary: value.inLibrary, source: { name: "Fixture source" }, categories: { nodes: value.categories.map((id) => ({ id })) }, chapters: { nodes: value.chapters } } };
    } else if (name === "GetSources") data = { sources: { totalCount: 1, nodes: [{ id: "fixture-source", name: "Fixture source", lang: "en", extension: { isInstalled: true } }] } };
    else if (name === "GetCategories") data = { categories: { nodes: [{ id: 0, name: "Default", order: 0 }, { id: 5, name: "Original category", order: 1 }, { id: 8, name: "Destination category", order: 2 }] } };
    else if (name === "FetchChapters") data = { fetchChapters: { chapters: titles.get(id)!.chapters } };
    else if (name === "FetchSourceManga") data = { fetchSourceManga: { hasNextPage: false, mangas: [...titles.values()].map((value) => ({ id: value.id, title: value.title, inLibrary: value.inLibrary, thumbnailUrl: "/placeholder-cover.svg" })) } };
    else if (name === "RefreshMigrationTarget") { events.push("refresh"); data = { fetchMangaAndChapters: { manga: { id }, chapters: titles.get(id)!.chapters.map(({ id }) => ({ id })) } }; }
    else if (name === "GetMigrationManga") {
      const value = titles.get(id)!; data = { manga: { id, url:"/edition/"+id,trackRecords:{nodes:options.tracker?[{id,mangaId:id,trackerId:7,remoteId:String(42+id),title:"Work "+id,private:true,status:1,score:0,lastChapterRead:1,tracker:{name:"Fixture service",isLoggedIn:true,isTokenExpired:false}}]:[]},title: value.title, sourceId: value.sourceId, inLibrary: value.inLibrary, categories: { nodes: value.categories.map((id) => ({ id })) } } };
    } else if (name === "GetMigrationChapters") {
      const value = titles.get(variables.mangaId)!; const after = variables.after; pagination.push({ mangaId: value.id, after });
      const nodes = value.chapters.slice(after ? 1 : 0, after ? undefined : 1);
      data = { chapters: { totalCount: value.chapters.length, pageInfo: { hasNextPage: !after && value.chapters.length > 1, endCursor: !after && value.chapters.length > 1 ? "next" : null }, nodes } };
    } else if (name === "GetSampleEdition") {
      const value=titles.get(variables.mangaId)!;
      const nodes=value.chapters.filter(row=>row.sourceOrder===variables.sourceOrder).map(row=>({
        ...row,manga:{id:value.id,title:value.title,sourceId:value.sourceId,url:"/edition/"+value.id},
      }));
      data={chapters:{totalCount:nodes.length,nodes:nodes.slice(0,2)}};
    } else if (name === "GetChapter") {
      const record = [...titles.values()].flatMap((value) => value.chapters).find((chapter) => chapter.id === id)!;
      data = { chapter: { ...record, manga: { title: titles.get(record.mangaId)!.title, sourceId: titles.get(record.mangaId)!.sourceId, chapters: { edges: [] } } } };
    } else if (name === "UpdateChapterProgress") {
      if (id === 202 && failing) return route.fulfill({ status: 503, json: { errors: [{ message: "Fixture copy is temporarily unavailable" }] } });
      const record = [...titles.values()].flatMap((value) => value.chapters).find((chapter) => chapter.id === id)!;
      Object.assign(record, variables.input.patch); events.push(`progress:${id}`); data = { updateChapter: { chapter: { ...record } } };
    } else if (name === "ToggleMangaLibrary") {
      titles.get(id)!.inLibrary = variables.input.patch.inLibrary; events.push(`library:${id}:${variables.input.patch.inLibrary}`);
      data = { updateManga: { manga: { id, inLibrary: titles.get(id)!.inLibrary } } };
    } else if (name === "UpdateMangaCategories") {
      titles.get(id)!.categories = [...new Set([...titles.get(id)!.categories, ...variables.input.patch.addToCategories])]; events.push("categories");
      data = { updateManga: { manga: { id } } };
    } else if (name === "GetLibrary") data = { mangas: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [...titles.values()].filter((value) => value.inLibrary).map((value) => ({ id: value.id, title: value.title, thumbnailUrl: "/placeholder-cover.svg", unreadCount: 0, downloadCount: 0, lastReadChapter: null, categories: { nodes: value.categories.map((id) => ({ id })) } })) } };
    else {
      const method = (mockSdk as unknown as Record<string, (args: unknown) => Promise<unknown>>)[name]; data = method ? await method(variables) : { __typename: "Query" };
    }
    await route.fulfill({ json: { data } });
  });
  await page.route("https://images.unsplash.com/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="150"/>' }));
  return { titles, events, notes, pagination, allowCopy: () => { failing = false; } };
}

async function review(page: Page) {
  await page.goto("/manga/1");
  await page.getByRole("button", { name: "Migrate Source", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Source migration", exact: true });
  await chooseOption(dialog.getByRole("combobox", { name: "Target source", exact: true }), "fixture-source");
  await dialog.getByRole("button", { name: "Search matching titles", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Migration fixture (current title)", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Migration destination", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Review: Migration fixture → Migration destination", exact: true })).toBeVisible();
  return dialog;
}

test("migration reviews fetched paginated chapters and copies while retaining the original by default", async ({ page }, info) => {
  const data = await fixture(page); const dialog = await review(page);
  expect(data.events).toEqual(["refresh"]);
  await expect(dialog.locator(".transfer-pair")).toContainText("Original");
  await expect(dialog.locator(".transfer-pair")).toContainText("Destination");
  await page.screenshot({path:info.outputPath("mapping.png")});
  expect(data.pagination).toEqual([{ mangaId: 1 }, { mangaId: 1, after: "next" }, { mangaId: 2 }, { mangaId: 2, after: "next" }]);
  await expect(dialog.getByText("2 matched · 0 unmatched · 0 ambiguous", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Replace original in library", exact: true })).not.toBeChecked();
  await dialog.getByRole("button", { name: "Copy and keep original", exact: true }).click();
  await expect(dialog.getByText("The original is kept in your library.", { exact: true })).toBeVisible();
  expect(data.titles.get(1)!.inLibrary).toBe(true); expect(data.titles.get(2)!.inLibrary).toBe(true);
  expect(data.titles.get(2)!.chapters).toMatchObject([{ isRead: true }, { isBookmarked: true, lastPageRead: 3 }]);
  expect(data.titles.get(2)!.categories).toEqual([8, 5]);
  await page.screenshot({ path: info.outputPath("migration-copy-verified.png") });
});

test("replacement happens only after every selected transfer is confirmed", async ({ page }) => {
  const data = await fixture(page); const dialog = await review(page);
  await dialog.getByRole("checkbox", { name: "Replace original in library", exact: true }).check();
  await dialog.getByRole("button", { name: "Copy and replace original", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Selected progress and categories verified", exact: true })).toBeVisible();
  expect(data.events[data.events.length - 1]).toBe("library:1:false"); expect(data.titles.get(1)!.inLibrary).toBe(false);
});

test("migration reviews both notes and confirms their copy before replacing the original", async ({ page }) => {
  const data = await fixture(page, { notes: true }); const dialog = await review(page);
  await dialog.getByText("Notes to keep with the destination", { exact: true }).click();
  await expect(dialog).toContainText("Original thought"); await expect(dialog).toContainText("Destination thought");
  await dialog.getByRole("checkbox", { name: "Replace original in library", exact: true }).check();
  await dialog.getByRole("button", { name: "Copy and replace original", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Selected progress and categories verified", exact: true })).toBeVisible();
  expect(data.notes.get(2)).toContain("Original thought"); expect(data.notes.get(2)).toContain("Destination thought");
  expect(data.notes.get(1)).toBe("Original thought"); expect(data.events.indexOf("notes:2")).toBeLessThan(data.events.indexOf("library:1:false"));
});

test("the user can select a partial copy while replacement remains disabled", async ({ page }) => {
  const data = await fixture(page); const dialog = await review(page);
  await dialog.getByRole("checkbox", { name: "Copy Chapter Two", exact: true }).uncheck();
  await expect(dialog.getByRole("checkbox", { name: "Replace original in library", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Copy and keep original", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Selected progress and categories verified", exact: true })).toBeVisible();
  expect(data.titles.get(2)!.chapters).toMatchObject([{ isRead: true }, { isBookmarked: false, lastPageRead: 0 }]);
  expect(data.titles.get(1)!.inLibrary).toBe(true);
});

test("an empty destination cannot change library membership", async ({ page }) => {
  const data = await fixture(page, { empty: true }); const dialog = await review(page);
  await expect(dialog.getByRole("button", { name: "Copy and keep original", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("checkbox", { name: "Replace original in library", exact: true })).toBeDisabled();
  expect(data.events).toEqual(["refresh"]);
});

test("ambiguous chapter matches stay visible and cannot be selected", async ({ page }) => {
  const data = await fixture(page, { ambiguous: true }); const dialog = await review(page);
  await expect(dialog.getByText("1 matched · 0 unmatched · 1 ambiguous", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Copy Chapter One", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("checkbox", { name: "Replace original in library", exact: true })).toBeDisabled();
  expect(data.events).toEqual(["refresh"]);
});

test("different page counts are disclosed and partial positions remain unchanged", async ({ page }) => {
  const data = await fixture(page, { changedPages: true }); const dialog = await review(page);
  const issues=dialog.getByRole("button",{name:/Needs review/});
  await issues.click();
  await expect(dialog.getByText(/other selections still apply/)).toBeVisible();
  await expect(dialog.getByText("2 selected")).toBeVisible();
  await dialog.getByRole("button",{name:"Show all",exact:true}).click();
  await expect(dialog.getByRole("checkbox",{name:"Copy Chapter One"})).toBeChecked();
  expect(data.events).toEqual(["refresh"]);
  await expect(dialog.getByText(/Page position will stay unchanged/)).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "Replace original in library", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Copy and keep original", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Selected progress and categories verified", exact: true })).toBeVisible();
  expect(data.titles.get(2)!.chapters[1]).toMatchObject({ isBookmarked: true, lastPageRead: 0 });
});

test("failed transfers retain the original and a refreshed retry finishes the copy", async ({ page }) => {
  const data = await fixture(page, { fail: true }); const dialog = await review(page);
  await dialog.getByRole("checkbox", { name: "Replace original in library", exact: true }).check();
  await dialog.getByRole("button", { name: "Copy and replace original", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Migration needs attention", exact: true })).toBeVisible();
  expect(data.titles.get(1)!.inLibrary).toBe(true); expect(data.events).not.toContain("library:1:false");
  data.allowCopy(); await dialog.getByRole("button", { name: "Refresh mapping", exact: true }).click();
  await expect(dialog.getByRole("button",{name:"Copy and keep original"})).toBeDisabled();
  await dialog.getByLabel("I reviewed both entries and want to retry").check();
  await expect(dialog.getByRole("heading", { name: /^Review:/ })).toBeVisible();
  await dialog.getByRole("checkbox", { name: "Replace original in library", exact: true }).check();
  await dialog.getByRole("button", { name: "Copy and replace original", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Selected progress and categories verified", exact: true })).toBeVisible();
  expect(data.titles.get(1)!.inLibrary).toBe(false);
});

test("closing a prepared review changes no library membership and restores focus", async ({ page }) => {
  const data = await fixture(page); const dialog = await review(page);
  await page.keyboard.press("Tab");
  expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Migrate Source", exact: true })).toBeFocused();
  expect(data.events).toEqual(["refresh"]);
});

test("duplicate merging uses the same review and preserves bookmarks and partial reading", async ({ page }) => {
  const data = await fixture(page, { duplicates: true });
  await page.goto("/settings/advanced");
  await page.getByRole("button", { name: "Review merge into 2", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Source migration", exact: true });
  await expect(dialog.getByRole("heading", { name: /^Review:/ })).toBeVisible();
  expect(data.events).toEqual(["refresh"]);
  await dialog.getByRole("checkbox", { name: "Replace original in library", exact: true }).check();
  await dialog.getByRole("button", { name: "Copy and replace original", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Selected progress and categories verified", exact: true })).toBeVisible();
  expect(data.titles.get(1)!.inLibrary).toBe(false);
  expect(data.titles.get(2)!.chapters).toMatchObject([{ isRead: true }, { isBookmarked: true, lastPageRead: 3 }]);
});

test("a lost removal stays reviewable after reload without replaying a write",async({page})=>{
  const data=await fixture(page);
  const dialog=await review(page);
  let removes=0;
  await page.route("**/api/graphql",async route=>{
    const {operationName,variables}=route.request().postDataJSON();
    if(operationName==="ToggleMangaLibrary" && variables.input.id===1){
      removes++;
      return route.abort("connectionreset");
    }
    return route.fallback();
  });
  await dialog.getByRole("checkbox",{name:"Replace original in library"}).check();
  await dialog.getByRole("button",{name:"Copy and replace original"}).click();
  await expect(dialog.getByText(/membership could not be confirmed/)).toBeVisible();
  data.titles.get(1)!.inLibrary=false;
  await page.goto("/settings/advanced");
  await page.reload();
  await page.getByRole("button",{name:"Check both entries"}).click();
  await expect(page.getByText("Original outside library · Destination in library")).toBeVisible();
  await page.getByRole("button",{name:"Dismiss record only"}).click();
  await expect(page.getByRole("heading",{name:"Migration recovery"})).toHaveCount(0);
  expect(removes).toBe(1);
});

test("tracker collisions keep the original and never bind or unbind a service",async({page})=>{
  const calls:string[]=[];
  page.on("request",request=>{if(request.url().endsWith("/api/graphql"))calls.push(request.postDataJSON().operationName);});
  const data=await fixture(page,{tracker:true});
  const dialog=await review(page);
  await expect(dialog.getByText(/Fixture service.*Destination link kept/)).toBeVisible();
  await expect(dialog.getByRole("checkbox",{name:"Replace original in library"})).toBeDisabled();
  await dialog.getByRole("button",{name:"Copy and keep original"}).click();
  await expect(dialog.getByText("The original is kept in your library.")).toBeVisible();
  expect(data.titles.get(1)!.inLibrary).toBe(true);
  expect(calls.filter(name=>/bindtrack|trackprogress/i.test(name))).toEqual([]);
});

test("only a reviewed layout crosses editions and automatic download policy stays behind",async({page})=>{
  await fixture(page,{layout:true});
  const dialog=await review(page);
  const layout=dialog.getByRole("checkbox",{name:/Copy saved reader layout/});
  await expect(layout).not.toBeChecked();
  await layout.check();
  await dialog.getByRole("button",{name:"Copy and keep original"}).click();
  await expect(dialog.getByText("The original is kept in your library.")).toBeVisible();
  const values=await page.evaluate(()=>Object.values(JSON.parse(localStorage.getItem("yomikura-settings")!).state.mangaSettingsOverrides));
  expect(values).toContainEqual({readerMode:"RTL",savedFor:"11111111-1111-4111-8111-111111111111"});
  expect(values).toHaveLength(2);
});

test("a false removal success response does not show a completed replacement",async({page})=>{
  const data=await fixture(page);
  const dialog=await review(page);
  await page.route("**/api/graphql",route=>{
    const {operationName,variables}=route.request().postDataJSON();
    if(operationName==="ToggleMangaLibrary" && variables.input.id===1)
      return route.fulfill({json:{data:{updateManga:{manga:{id:1,inLibrary:false}}}}});
    return route.fallback();
  });
  await dialog.getByRole("checkbox",{name:"Replace original in library"}).check();
  await dialog.getByRole("button",{name:"Copy and replace original"}).click();
  await expect(dialog.getByText(/original is still in the library/)).toBeVisible();
  expect(data.titles.get(1)!.inLibrary).toBe(true);
});

test("variant search is bounded, deduplicated and never migrates by itself",async({page})=>{
  const data=await fixture(page);
  const terms:string[]=[];
  await page.route("**/api/graphql",route=>{
    const {operationName,variables}=route.request().postDataJSON();
    if(operationName==="FetchSourceManga")terms.push(variables.input.query);
    return route.fallback();
  });
  await page.goto("/manga/1");
  await page.getByRole("button",{name:"Migrate Source",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Source migration"});
  await chooseOption(dialog.getByRole("combobox",{name:"Target source"}),"fixture-source");
  await dialog.getByLabel("Search query").fill("Night-Sky (Edition)");
  await dialog.getByLabel(/Additional terms/).fill("vol 2");
  await dialog.getByLabel(/Try title variants/).check();
  await dialog.getByRole("button",{name:"Search matching titles"}).click();
  await expect(dialog.getByRole("button",{name:"Migration destination"})).toHaveCount(1);
  expect(terms).toEqual(["Night-Sky (Edition) vol 2","Night-Sky vol 2","Night Sky vol 2"]);
  expect(data.events).toEqual([]);
});

test("a stock server without guarded writes keeps a partial position on the original",async({page})=>{
  const data=await fixture(page);
  await page.route("**/api/graphql",route=>route.request().postDataJSON().operationName==="ProgressUpdateCapability"
    ? route.fulfill({json:{data:{__type:{inputFields:[]}}}}) : route.fallback());
  const dialog=await review(page);
  await expect(dialog.getByText(/cannot check for simultaneous edits/)).toBeVisible();
  await expect(dialog.getByRole("checkbox",{name:"Replace original in library"})).toBeDisabled();
  await dialog.getByRole("button",{name:"Copy and keep original"}).click();
  await expect(dialog.getByText("The original is kept in your library.")).toBeVisible();
  expect(data.titles.get(2)!.chapters[1]).toMatchObject({isBookmarked:true,lastPageRead:0});
  expect(data.titles.get(1)!.chapters[1].lastPageRead).toBe(3);
});

test("reopening after a partial copy never sends another write",async({page})=>{
  const data=await fixture(page,{fail:true});
  const dialog=await review(page);
  await dialog.getByRole("button",{name:"Copy and keep original"}).click();
  await expect(dialog.getByRole("heading",{name:"Migration needs attention"})).toBeVisible();
  const before=[...data.events];
  data.allowCopy();
  await page.goto("/settings/advanced");
  await page.reload();
  await page.getByRole("button",{name:"Check both entries"}).click();
  await expect(page.getByText("Original in library · Destination in library")).toBeVisible();
  expect(data.events).toEqual(before);
  expect(data.titles.get(2)!.chapters[1].lastPageRead).toBe(0);
});

test("a reviewed batch runs only after confirmation and preserves the original",async({page})=>{
  const data=await fixture(page);
  await page.goto("/settings/advanced");
  await page.getByText("Migrate multiple titles",{exact:true}).click();
  await page.getByLabel(/Select original Migration fixture/).check();
  await page.getByRole("button",{name:"Review destination for Migration fixture"}).click();
  const dialog=page.getByRole("dialog",{name:"Source migration"});
  await chooseOption(dialog.getByRole("combobox",{name:"Target source"}),"fixture-source");
  await dialog.getByRole("button",{name:"Search matching titles"}).click();
  await dialog.getByRole("button",{name:"Migration destination"}).click();
  await dialog.getByRole("button",{name:"Add to migration batch"}).click();
  await page.getByRole("button",{name:"Run migration batch (1)"}).click();
  expect(data.events).toEqual(["refresh"]);
  await page.getByRole("button",{name:"Run migration batch",exact:true}).click();
  await expect(page.getByText("Copied. Original kept.")).toBeVisible();
  expect(data.titles.get(1)!.inLibrary).toBe(true);
  expect(data.titles.get(2)!.inLibrary).toBe(true);
});

test("on-demand duplicate evidence finds a shared provider across different titles",async({page})=>{
  const data=await fixture(page);
  data.titles.get(2)!.inLibrary=true;
  await page.route("**/api/graphql",route=>{
    if(route.request().postDataJSON().operationName!=="MigrationCandidates")return route.fallback();
    const nodes=[...data.titles.values()].map(({id,title})=>({id,title,trackRecords:{nodes:[{trackerId:7,remoteId:"9999999999999"}]}}));
    return route.fulfill({json:{data:{mangas:{nodes,totalCount:2,pageInfo:{hasNextPage:false}}}}});
  });
  await page.goto("/settings/advanced");
  await expect(page.getByRole("button",{name:"Review merge into 2"})).toHaveCount(0);
  await page.getByRole("checkbox",{name:/Also compare tracker IDs/}).check();
  await expect(page.getByText(/Matched by Tracker/)).toBeVisible();
  await expect(page.getByRole("button",{name:"Review merge into 2"})).toBeVisible();
  expect(data.events).toEqual([]);
});

test("device migration fetches independent artwork and keeps the pinned original bytes",async({page})=>{
  const data=await fixture(page);
  await page.goto("/manga/1");
  await page.getByRole("button",{name:"Migrate Source",exact:true}).waitFor();
  const url=backend+"/seed-original";
  await page.evaluate(async({backend,url})=>{
    const req=indexedDB.open("yomikura-offline",4);
    const db=await new Promise<IDBDatabase>(resolve=>{req.onsuccess=()=>resolve(req.result);});
    const marker="11111111-1111-4111-8111-111111111111";
    const cache=await caches.open("yomikura-page-cache");
    await cache.put(url,new Response("protected-original"));
    const tx=db.transaction("chapters","readwrite");
    tx.objectStore("chapters").put({id:101,mangaId:1,sourceOrder:1,chapterNumber:1,name:"Chapter One",mangaTitle:"Migration fixture",scanlator:"Fixture",
      pageCount:1,cachedAt:1,totalSizeBytes:18,cacheKey:backend+"::101::library:"+marker,libraryId:marker,serverBaseUrl:backend,isDemo:false,pinned:true,pages:[url],cachedUrls:[url]});
    await new Promise<void>(resolve=>{tx.oncomplete=()=>resolve();});
    db.close();
  },{backend,url});
  await page.route("**/api/graphql",route=>{
    const {operationName,variables}=route.request().postDataJSON();
    if(operationName==="FetchChapterPages") return route.fulfill({json:{data:{fetchChapterPages:{pages:["new-page"]}}}});
    if(operationName==="GetChapter" && variables.id===201)
      return route.fulfill({json:{data:{chapter:{...data.titles.get(2)!.chapters[0],manga:{title:"Migration destination",sourceId:"fixture-source"}}}}});
    return route.fallback();
  });
  await page.route("**/api/v1/manga/2/chapter/1/page/0",route=>route.fulfill({contentType:"image/svg+xml",headers:{"access-control-allow-origin":"*"},body:'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="40"><rect width="20" height="40" fill="blue"/></svg>'}));
  const dialog=await review(page);
  await dialog.getByLabel(/Queue fresh device copies/).check();
  await dialog.getByRole("button",{name:"Copy and keep original"}).click();
  await expect(dialog.getByText(/1 offline save requested/)).toBeVisible();
  await page.goto("/downloads");
  await expect(page.getByText("Migration destination",{exact:true}).first()).toBeVisible();
  await expect.poll(()=>page.evaluate(async()=>{
    const req=indexedDB.open("yomikura-offline",4);
    const db=await new Promise<IDBDatabase>(resolve=>{req.onsuccess=()=>resolve(req.result);});
    const read=db.transaction("chapters").objectStore("chapters").getAll();
    const rows=await new Promise<typeof read.result>(resolve=>{read.onsuccess=()=>resolve(read.result);});
    db.close();
    return rows.map(row=>row.id).sort();
  })).toEqual([101,201]);
  expect(await page.evaluate(async url=>(await (await caches.open("yomikura-page-cache")).match(url))?.text(),url)).toBe("protected-original");
});

test("return from chapter mapping restores migration search and Escape", async ({page}) => {
  const data = await fixture(page);
  const dialog = await review(page);
  await dialog.getByRole("button", {name:"Choose another title"}).press("Enter");
  await expect(dialog.getByRole("textbox", {name:"Search query"})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(data.events).toEqual(["refresh"]);
});

test("cancelling a delayed migration never opens the editor or refreshes a destination",async({page})=>{
  const data=await fixture(page);
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve});
  await page.route(/\/SourceMigrationDialog-.*\.js$/,async route=>{await gate;await route.continue()});
  try{
    await page.goto("/manga/1");
    const trigger=page.getByRole("button",{name:"Migrate Source",exact:true});
    await trigger.press("Enter");
    await page.locator(".wait-dialog").getByRole("button",{name:"Cancel"}).click();
    await expect(trigger).toBeFocused();
    release();
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("dialog",{name:"Source migration"})).toHaveCount(0);
    expect(data.events).toEqual([]);
  } finally {release()}
});

for (const width of [1024,1440]) test("edition sampling preserves mapping, focus and source results at "+width,async({page},info)=>{
  await page.setViewportSize({width,height:width===1024?768:900});
  const data=await fixture(page);
  const requests:string[]=[];
  const mutations:string[]=[];
  page.on("request",request=>{
    if(request.method()==="POST" && request.url()===backend+"/api/graphql"){
      const {query,operationName}=request.postDataJSON();
      if(/\bmutation\b/.test(query))mutations.push(operationName);
    }
  });
  await page.route(backend+"/api/v1/manga/*/chapter/*/page/*",async route=>{
    requests.push(route.request().url());
    return route.fulfill({contentType:"image/webp",path:"public/demo/moonlit-courier-page.webp"});
  });
  const dialog=await review(page);
  const before=mutations.slice();
  await expect(dialog.locator(".edition-inspect")).toContainText("Next unread · Chapter Two → Chapter Two");
  await expect(dialog.locator(".transfer-pair")).toContainText("Latest listed");
  await expect(dialog.locator(".transfer-pair")).toContainText("Chapter Two");
  await page.screenshot({path:info.outputPath("editions.png"),animations:"disabled"});
  const copy=dialog.getByRole("checkbox",{name:"Copy Chapter One",exact:true});
  await copy.uncheck();
  const launch=dialog.getByRole("button",{name:"Inspect chapters"});
  await launch.press("Enter");
  const sample=page.getByRole("dialog",{name:"Migration destination",exact:true});
  const search=sample.getByRole("searchbox");
  await expect(search).toBeFocused();
  expect(requests).toEqual([]);
  await search.fill("#2");
  await expect(sample.locator(".sample-list button")).toHaveCount(1);
  await sample.getByRole("button",{name:/Chapter Two/}).press("Enter");
  await expect(sample.getByRole("img",{name:"Page 1"})).toBeVisible();
  await sample.getByRole("button",{name:"Next",exact:true}).click();
  await expect(sample.getByRole("img",{name:"Page 2"})).toBeVisible();
  await page.screenshot({path:info.outputPath("edition.png"),animations:"disabled"});
  await sample.getByRole("button",{name:"Next",exact:true}).click();
  await expect(sample.getByRole("img",{name:"Page 3"})).toBeVisible();
  await expect(sample.getByRole("button",{name:"Next",exact:true})).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(sample).toHaveCount(0);
  await expect(launch).toBeFocused();
  await expect(copy).not.toBeChecked();
  await expect(dialog.getByRole("checkbox",{name:"Replace original in library"})).not.toBeChecked();
  await expect(page).toHaveURL(/\/manga\/1$/);
  await page.screenshot({path:info.outputPath("comparison.png"),animations:"disabled"});
  await dialog.getByRole("button",{name:"Back to matches"}).click();
  await expect(dialog.getByRole("button",{name:"Migration destination",exact:true})).toBeFocused();
  expect(requests).toEqual([0,1,2].map(i=>backend+"/api/v1/manga/2/chapter/2/page/"+i));
  expect(mutations).toEqual(before);
  expect(data.events).toEqual(["refresh"]);
});

test("a replaced chapter is never sampled and unknown page lists stay read only",async({page})=>{
  const data=await fixture(page);
  const rows=data.titles.get(2)!.chapters;
  rows[0].pageCount=-1;
  let images=0;
  await page.route(backend+"/api/v1/manga/*/chapter/*/page/*",r=>{images++;return r.abort()});
  const dialog=await review(page);
  await dialog.getByRole("button",{name:"Inspect chapters"}).click();
  const sample=page.getByRole("dialog",{name:"Migration destination",exact:true});
  await sample.getByRole("button",{name:/Chapter One/}).click();
  await expect(sample.getByText(/No safe preview/)).toBeVisible();
  rows[1].sourceOrder=99;
  await sample.getByRole("button",{name:/Chapter Two/}).click();
  await expect(sample.getByRole("alert")).toContainText("No safe preview");
  expect(images).toBe(0);
  expect(data.events).toEqual(["refresh"]);
});

for(const timing of ["before","after","cancel"])test("edition samples reject ambiguous chapter order and late images · "+timing,async({page})=>{
  const data=await fixture(page);
  const first=data.titles.get(2)!.chapters[0];
  let images=0;
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve});
  await page.route(backend+"/api/v1/manga/*/chapter/*/page/*",async route=>{
    images++;
    await gate;
    await route.fulfill({contentType:"image/webp",path:"public/demo/moonlit-courier.webp"});
  });
  const dialog=await review(page);
  const launch=dialog.getByRole("button",{name:"Inspect chapters"});
  await launch.click();
  const sample=page.getByRole("dialog",{name:"Migration destination",exact:true});
  if(timing==="before")first.sourceOrder=2;
  await sample.getByRole("button",{name:/Chapter Two/}).click();
  if(timing!=="before"){
    await expect.poll(()=>images).toBe(1);
    if(timing==="after")first.sourceOrder=2;
    else await page.keyboard.press("Escape");
  }
  release();
  if(timing==="cancel"){
    await expect(launch).toBeFocused();
    await launch.click();
    await expect(sample.getByRole("searchbox")).toBeFocused();
  }else await expect(sample.getByRole("alert")).toBeVisible();
  expect(images).toBe(timing==="before"?0:1);
  await expect(sample.locator("img")).toHaveCount(0);
  expect(data.events).toEqual(["refresh"]);
});

test("edition sampling rejects a same-address library replacement",async({page})=>{
  await fixture(page);
  const dialog=await review(page);
  let images=0;
  await page.route(backend+"/api/v1/manga/*/chapter/*/page/*",route=>{images++;return route.abort()});
  await page.route(backend+"/api/graphql",route=>{
    if(route.request().postDataJSON().operationName!=="YomikuraLibraryIdentity")return route.fallback();
    return route.fulfill({json:{data:{metas:{nodes:[{key:"yomikura.library.identity.v1",value:"33333333-3333-4333-8333-333333333333"}]}}}});
  });
  await dialog.getByRole("button",{name:"Inspect chapters"}).click();
  const sample=page.getByRole("dialog",{name:"Migration destination"});
  await sample.getByRole("button",{name:/Chapter Two/}).click();
  await expect(sample.getByRole("alert")).toBeVisible();
  expect(images).toBe(0);
});

for(const ambiguous of [false,true])test("migration explains next unread coverage without choosing an edition, ambiguous="+ambiguous,async({page})=>{
  const data=await fixture(page);
  const target=data.titles.get(2)!.chapters;
  if(ambiguous)target.push({...target[1],id:203,sourceOrder:3});
  else target.pop();
  const dialog=await review(page);
  await expect(dialog.locator(".edition-inspect")).toContainText("Next unread · Chapter Two → "+(ambiguous?"Multiple matches":"No match"));
  await expect(dialog.getByRole("checkbox",{name:"Replace original in library"})).toBeDisabled();
  expect(data.events).toEqual(["refresh"]);
});

// These accessible names also verify integration with the existing reader dictionary.
const readerNames: Record<string, { mode_rtl: string; migrate_source: string }> = {
  de: {"mode_rtl": "Von rechts nach links", "migrate_source": "Quelle wechseln"},
  en: {"mode_rtl": "Right to left", "migrate_source": "Migrate Source"},
  es: {"mode_rtl": "De derecha a izquierda", "migrate_source": "Migrar fuente"},
  fr: {"mode_rtl": "De droite à gauche", "migrate_source": "Changer de source"},
  it: {"mode_rtl": "Da destra a sinistra", "migrate_source": "Migra fonte"},
  ja: {"mode_rtl": "右から左", "migrate_source": "ソースを移行"},
  ko: {"mode_rtl": "오른쪽에서 왼쪽으로", "migrate_source": "소스 이전"},
  pt: {"mode_rtl": "Da direita para a esquerda", "migrate_source": "Migrar fonte"},
  ru: {"mode_rtl": "Справа налево", "migrate_source": "Сменить источник"},
  zh: {"mode_rtl": "从右到左", "migrate_source": "迁移来源"},
};

for (const language of Object.keys(translations)) for (const desktop of [false, true]) {
  test("edition review in " + language + (desktop ? " desktop" : " web"), async ({ page }, info) => {
    const copy: typeof english = (await import("../../src/locales/migration/migration-" + language)).default;
    const reading = readerNames[language];
    if (desktop) await desktopPreview(page, 1024, 768, "dark", language);
    else await page.setViewportSize({ width: 1280, height: 800 });
    const state = await fixture(page, { language, ambiguous: true, changedPages: true, notes: true, layout: true });
    await page.goto("/manga/1");
    const open = page.getByRole("button", { name: reading.migrate_source, exact: true });
    await open.click();
    const dialog = page.getByRole("dialog", { name: copy.title, exact: true });
    const query = dialog.getByRole("textbox", {name:copy.query, exact:true});
    await query.fill("ليلة 海辺");
    await expect(query).toHaveCSS("direction", "rtl");
    await query.evaluate(node => node.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, isComposing: true })));
    await expect(query).toHaveValue("ليلة 海辺");
    await query.fill("Migration fixture");
    await chooseOption(dialog.getByRole("combobox", {name:copy.source, exact:true}), "fixture-source");
    await dialog.getByRole("button", {name:copy.search, exact:true}).click();
    await dialog.getByRole("button", {name:"Migration destination",exact:true}).click();
    await expect(dialog.getByText(copy.skipped, {exact:true})).toBeVisible();
    await expect(dialog.getByRole("checkbox",{name:copy.copyChapter.replace("{name}", "Chapter One")})).toBeDisabled();
    await expect(dialog.getByRole("checkbox",{name:copy.replace,exact:true})).toBeDisabled();
    await expect(dialog.getByText(copy.layout.replace("{mode}", reading.mode_rtl))).toBeVisible();
    const notes = dialog.getByText(copy.notes, {exact:true});
    await notes.press("Enter");
    await expect(dialog.getByText(copy.notesHint, {exact:true})).toBeVisible();
    await notes.press("Tab");
    await expect(dialog.getByRole("button", { name:copy.confirmKeep,exact:true })).toBeFocused();
    expect(await dialog.locator(".transfer-stage").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if (["de","ru","ja"].includes(language)) await page.screenshot({path:info.outputPath("review-"+language+".png")});
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();
    expect(state.events).toEqual(["refresh"]);
    expect(state.titles.get(1)!.inLibrary).toBe(true);
    expect(state.titles.get(2)!.inLibrary).toBe(false);
  });
}

test("German recovery keeps a changed receipt and rechecks membership", async ({page}, info) => {
  const state = await fixture(page);
  const dialog = await review(page);
  let removes = 0;
  await page.route("**/api/graphql", async route => {
    const {operationName, variables} = route.request().postDataJSON();
    if (operationName === "ToggleMangaLibrary" && variables.input.id === 1) {
      removes++;
      return route.abort("connectionreset");
    }
    return route.fallback();
  });
  await dialog.getByRole("checkbox", {name:"Replace original in library"}).check();
  await dialog.getByRole("button", {name:"Copy and replace original"}).click();
  await expect(dialog.getByText(/membership could not be confirmed/)).toBeVisible();
  const originalEvents = [...state.events];
  await page.evaluate(() => {
    const prefs = JSON.parse(localStorage.getItem("yomikura-settings")!);
    prefs.state.language = "de";
    localStorage.setItem("yomikura-settings", JSON.stringify(prefs));
  });
  await page.goto("/settings/advanced");
  const copy = (await import("../../src/locales/migration/migration-de")).default;
  const check = page.getByRole("button", {name: copy.checkBoth, exact: true});
  const dismiss = page.getByRole("button", {name: copy.dismiss, exact: true});
  await check.click();
  await expect(dismiss).toBeVisible();
  await expect(page.getByText(copy.membershipHint, {exact:true})).toBeVisible();
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("yomikura-migration-checks");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("receipts", "readwrite");
        const store = tx.objectStore("receipts");
        const request = store.getAll();
        request.onsuccess = () => {
          if (request.result.length !== 1) return tx.abort();
          const row = request.result[0];
          store.put({ ...row, updated: row.updated + 60000 });
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
    window.dispatchEvent(new Event("yomi-migration-changed"));
  });
  await expect(dismiss).toHaveCount(0);
  await check.click();
  await expect(dismiss).toBeVisible();
  state.titles.get(1)!.inLibrary = false;
  await dismiss.click();
  await expect(page.getByText(new RegExp(copy.outside))).toBeVisible();
  await expect(dismiss).toBeVisible();
  await page.screenshot({path: info.outputPath("recovery-de.png")});
  await dismiss.click();
  await expect(page.getByRole("heading", {name:copy.recovery})).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByText(copy.checkBoth)).toHaveCount(0);
  expect(state.events).toEqual(originalEvents);
  expect(removes).toBe(1);
});

test("a lost removal remains uncertain through a failed refresh and blocks further copying", async ({page}) => {
  const state = await fixture(page);
  const dialog = await review(page);
  let failRefresh = false;
  let failedRefreshes = 0;
  let removes = 0;
  await page.route("**/api/graphql", async route => {
    const {operationName,variables} = route.request().postDataJSON();
    if (operationName === "ToggleMangaLibrary" && variables.input.id === 1) {
      removes++;
      return route.abort("connectionreset");
    }
    if (operationName === "RefreshMigrationTarget" && failRefresh) {
      failedRefreshes++;
      return route.fulfill({json:{errors:[{message:"No response from the catalog"}]}});
    }
    return route.fallback();
  });
  await dialog.getByRole("checkbox", {name:"Replace original in library"}).check();
  await dialog.getByRole("button", {name:"Copy and replace original"}).click();
  const unknown = dialog.getByText(/membership could not be confirmed/);
  await expect(unknown).toBeVisible();
  const before = [...state.events];
  failRefresh = true;
  await dialog.getByRole("button",{name:"Refresh mapping"}).click();
  await expect.poll(() => failedRefreshes).toBe(1);
  await expect(dialog.getByRole("alert")).toContainText("The request couldn’t be confirmed.");
  await expect(unknown).toBeVisible();
  await expect(dialog.getByText(/stopped before removing/)).toHaveCount(0);
  failRefresh = false;
  await dialog.getByRole("button",{name:"Refresh mapping"}).click();
  const recovery = dialog.getByRole("link",{name:"Migration recovery",exact:true});
  await expect(recovery).toBeVisible();
  await expect(unknown).toBeVisible();
  await expect(dialog.getByText(/original stays in your library/)).toHaveCount(0);
  await expect(dialog.getByRole("button",{name:/Copy and/})).toHaveCount(0);
  await recovery.click();
  await expect(page.getByRole("button",{name:"Check both entries"})).toBeVisible();
  expect(removes).toBe(1);
  expect(state.events).toEqual([...before, "refresh"]);
});

for (const language of Object.keys(translations)) {
  test("reviewed batch can be cancelled without losing the selection · " + language, async ({page},info) => {
    const labels = (await import("../../src/locales/editions/editions-" + language)).default;
    const transfer = (await import("../../src/locales/migration/migration-" + language)).default;
    const state = await fixture(page, {language});
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto("/settings/advanced");
    await page.getByText(labels.multiple, { exact:true }).press("Enter");
    const batch = page.getByRole("region", { name: labels.batchTitle, exact: true });
    const original = batch.getByRole("checkbox", {name: labels.pick.replace("{name}", "Migration fixture").replace("{id}", "1"), exact:true});
    await original.check();
    await batch.getByRole("button", {name: labels.destinationFor.replace("{name}", "Migration fixture"), exact:true}).press("Enter");
    const dialog = page.getByRole("dialog", { name:transfer.title, exact:true });
    await chooseOption(dialog.getByRole("combobox",{name:transfer.source,exact:true}),"fixture-source");
    await dialog.getByRole("button", {name:transfer.search,exact:true}).click();
    await dialog.getByRole("button", {name:"Migration destination",exact:true}).click();
    await dialog.getByRole("button", {name:transfer.batch,exact:true}).click();
    const run = batch.getByRole("button", { name:labels.run + " (1)",exact:true });
    await run.press("Enter");
    const confirm = page.getByRole("alertdialog", { name:labels.confirm,exact:true });
    await expect(confirm).toContainText(labels.keepAll);
    await expect(confirm.getByRole("button").first()).toBeFocused();
    if (["de","ru","ja"].includes(language)) await page.screenshot({ path: info.outputPath("batch-" + language + ".png") });
    await page.keyboard.press("Escape");
    await expect(confirm).toHaveCount(0);
    await expect(original).toBeChecked();
    await expect(run).toBeEnabled();
    await expect(run).toBeFocused();
    expect(state.events).toEqual(["refresh"]);
    expect(state.titles.get(1)!.inLibrary).toBe(true);
    expect(state.titles.get(2)!.inLibrary).toBe(false);
  });
}

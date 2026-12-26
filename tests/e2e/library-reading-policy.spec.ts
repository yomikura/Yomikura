import { chooseOption } from "./fixtures/themedSelect";
import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chapterConnection } from "./fixtures/chapterConnection";
const first = "http://127.0.0.1:45677", second = "http://127.0.0.1:45678";
async function fixture(page: Page, beforeProgress?: () => Promise<void>, mixedCategory = false) {
  const historyTime = Date.now() - 20_000;
  const queued: number[] = [];
  const collectionWrites: number[] = [];
  const chapters = [
    { id: 12, name: "Read chapter A", chapterNumber: 1, sourceOrder: 1, isRead: true, scanlator: "A", isBookmarked: false },
    { id: 13, name: "Duplicate chapter B", chapterNumber: 2, sourceOrder: 2, isRead: false, scanlator: "B", isBookmarked: false },
    { id: 14, name: "Selected chapter A", chapterNumber: 2, sourceOrder: 3, isRead: false, scanlator: "A", isBookmarked: true },
    { id: 15, name: "Special chapter A", chapterNumber: -1, sourceOrder: 4, isRead: false, scanlator: "A", isBookmarked: true },
  ].map((chapter) => ({ ...chapter, mangaId: 42, isDownloaded: false, lastPageRead: 0, pageCount: 2, uploadDate: "1000" }));
  const mangas = [42, 43, 44, 45].map((id, index) => ({ id, title: ["Device only", "Server only", "Both copies", "No downloads"][index], downloadCount: index === 1 || index === 2 ? 1 : 0, unreadCount: 4, lastReadChapter: null, thumbnailUrl: null, categories: { nodes: [] as { id: number }[] } }));
  if (mixedCategory) mangas[0].categories.nodes.push({ id: 2 });
  await page.addInitScript(({ first, second }) => {
    if (localStorage.getItem("yomikura-settings")) return;
    localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { serverBaseUrl: first, mockMode: false, connectionStatus: "connected", readerMode: "LTR", pageSpread: "SINGLE", autoDownloadCount: 0, autoDeleteReadChapters: false, infiniteChapterReading: false, pageTransition: "none", activeProfileId: "first", profiles: [{ id: "first", name: "First", url: first }, { id: "second", name: "Second", url: second }] } }));
  }, { first, second });
  await page.route("**/api/graphql", async (route) => {
    const { query, variables = {}, operationName } = route.request().postDataJSON(); const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
    const chapter = chapters.find((chapter) => chapter.id === (variables.id ?? variables.input?.id ?? variables.input?.chapterId));
    let data: unknown;
    if (name === "GetLibrary") data = { mangas: { nodes: mangas, pageInfo: { hasNextPage: false, endCursor: null } } };
    else if (name === "GetMangaDetails") {
      const original = await mockSdk.GetMangaDetails({ id: 42 });
      const manga = mangas.find(({ id }) => id === variables.id)!;
      const entries = manga.id === 42 ? chapters : [{ ...chapters[1], id: manga.id * 100 + 1, mangaId: manga.id }];
      data = { manga: { ...original.manga, ...manga, inLibrary: true, chapters: { nodes: entries, edges: [entries[0], entries.at(-1)].map((node) => ({ node })) } } };
    }
    else if (name === "GetMigrationManga") data = { manga: { ...mangas.find(({ id }) => id === variables.id), inLibrary: true } };
    else if (name === "GetCategories") data = { categories: { nodes: [{ id: 2, name: "Weekend shelf", order: 1 }] } };
    else if (name === "UpdateMangaCategories") {
      const { id, patch } = variables.input;
      const manga = mangas.find((book) => book.id === id)!;
      const next = new Set(manga.categories.nodes.map((category) => category.id));
      for (const id of patch.addToCategories) next.add(id);
      for (const id of patch.removeFromCategories) next.delete(id);
      manga.categories.nodes = [...next].map((id) => ({ id }));
      collectionWrites.push(id);
      data = { updateMangaCategories: { manga: { id } } };
    }
    else if (name === "GetHistory") data = { chapters: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: chapters.map((chapter) => ({ ...chapter, lastReadAt: String(historyTime + (chapter.id === 14 ? 10_000 : chapter.id)), manga: { id: 42, title: "Device only", thumbnailUrl: null } })), edges: [chapters[0], chapters[chapters.length - 1]].map((node) => ({ node })) } };
    else if (name === "EnqueueChapterDownload") { queued.push(variables.input.id); data = await mockSdk.EnqueueChapterDownload(variables); }
    else if (name === "FetchChapters") data = { fetchChapters: { chapters } };
    else if (name === "GetReadingChapters") data = chapterConnection(42, chapters);
    else if (name === "GetChapter") data = { chapter: { ...chapter, manga: { title: "Device only", chapters: { edges: chapters.map((node) => ({ node })) } } } };
    else if (name === "FetchChapterPages") data = { fetchChapterPages: { pages: [0, 1].map((index) => `${new URL(route.request().url()).origin}/api/v1/manga/42/chapter/${chapter!.sourceOrder}/page/${index}`) } };
    else if (name === "UpdateChapterProgress") {
      await beforeProgress?.();
      Object.assign(chapter!, variables.input.patch);
      data = { updateChapter: { chapter } };
    }
    else { const method = (mockSdk as unknown as Record<string, (input: unknown) => Promise<unknown>>)[name!]; data = method ? await method(variables) : { __typename: "Query" }; }
    await route.fulfill({ json: { data } });
  });
  await page.route("**/api/v1/manga/*/chapter/*/page/*", (route) => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#31574e"/></svg>' }));
  await page.goto("/library"); await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await page.evaluate(async ({ first }) => {
    const open = indexedDB.open("yomikura-offline", 4);
    const db = await new Promise<IDBDatabase>((resolve, reject) => { open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error); });
    try { await new Promise<void>((resolve, reject) => { const tx = db.transaction("chapters", "readwrite"); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
      for (const id of [42, 44]) tx.objectStore("chapters").put({ cacheKey: `${first}::${id + 100}`, libraryId: "11111111-1111-4111-8111-111111111111", serverBaseUrl: first, isDemo: false, id: id + 100, name: "Saved chapter", chapterNumber: 1, mangaId: id, mangaTitle: id === 42 ? "Device only" : "Both copies", sourceOrder: 1, pageCount: 1, pages: ["/0"], cachedUrls: [], totalSizeBytes: 0, cachedAt: Date.now() });
    }); } finally { db.close(); }
  }, { first });
  await page.reload(); await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  return { mangas, chapters, queued, collectionWrites };
}
test("library download views cover all four combinations with correct title counts", async ({ page }) => {
  const { mangas } = await fixture(page);
  await chooseOption(page.getByRole("combobox", { name: "Collection", exact: true }), "smart:on_device");
  await expect(page.getByText("2 books shown", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Device only", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Server only", exact: true })).toHaveCount(0);
  await chooseOption(page.getByRole("combobox", { name: "Collection", exact: true }), "smart:on_server");
  await expect(page.getByText("2 books shown", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Device only", exact: true })).toHaveCount(0);
  await chooseOption(page.getByRole("combobox", { name: "Collection", exact: true }), "smart:downloaded");
  await expect(page.getByText("3 books shown", { exact: true })).toBeVisible(); expect(mangas[0].downloadCount).toBe(0);
  await chooseOption(page.getByRole("combobox", { name: "Server profile", exact: true }), "second");
  await chooseOption(page.getByRole("combobox", { name: "Collection", exact: true }), "smart:on_device"); await expect(page.getByText("0 books shown", { exact: true })).toBeVisible();
});
test("scanlator/unread policy is shared by Continue and next/previous and persists on reload", async ({ page }) => {
  const state = await fixture(page); await page.goto("/manga/42");
  await page.getByRole("button", { name: "Chapter search and filters" }).click();
  await page.getByRole("group", { name:"Filter chapter status" }).getByRole("button", { name:/^Unread/ }).click(); await chooseOption(page.getByLabel("Filter scanlator"), "A");
  await expect(page.getByRole("link", { name: /^Duplicate chapter B/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Continue", exact: true })).toHaveAttribute("href", "/reader/14");
  await page.reload(); await page.getByRole("button", { name: "Chapter search and filters" }).click(); await expect(page.getByLabel("Filter scanlator")).toHaveAttribute("data-value", "A");
  await page.getByRole("link", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("link", { name: "Next", exact: true })).toHaveAttribute("href", "/reader/15");
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => state.chapters.find((chapter) => chapter.id === 14)!.isRead).toBe(true);
  await expect(page.getByRole("link", { name: "Next", exact: true })).toHaveAttribute("href", "/reader/15");
  await page.getByRole("link", { name: "Next", exact: true }).click(); await expect(page.getByText("Special chapter A", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Next", exact: true })).toHaveCount(0);
});
test("newest-first chapter display keeps Continue and reader navigation moving forwards", async ({ page }) => {
  await fixture(page); await page.goto("/manga/42");
  await page.getByRole("button", { name: "Chapter search and filters" }).click();
  await page.getByRole("button", { name: "Ascending chapters", exact: true }).click();
  await expect(page.getByRole("link", { name: "Continue", exact: true })).toHaveAttribute("href", "/reader/13");
  await page.getByRole("link", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("link", { name: "Next", exact: true })).toHaveAttribute("href", "/reader/14");
  await page.getByRole("link", { name: "Next", exact: true }).click();
  await expect(page.getByRole("link", { name: "Next", exact: true })).toHaveAttribute("href", "/reader/15");
});
test("bulk library downloads include unread middle chapters when edges contain only boundaries", async ({ page }) => {
  const state = await fixture(page);
  await page.locator(".yomi-bookshelf").getByRole("link", { name: "Device only", exact: true }).click({ button: "right" });
  await page.getByRole("button", { name: "Download", exact: true }).click();
  await expect.poll(() => state.queued).toEqual([13, 14, 15]);
});
test("chapter download is visibly unavailable during a pending bookmark update", async ({ page }) => {
  let release = () => {};
  const hold = new Promise<void>((resolve) => { release = resolve; });
  const state = await fixture(page, () => hold);
  await page.goto("/manga/42");
  const download = page.getByRole("button", { name: "Download Duplicate chapter B through Suwayomi", exact: true });
  await expect(download).toBeEnabled();
  try {
    await page.getByRole("button", { name: "Actions for Duplicate chapter B", exact: true }).click();
    await page.getByRole("menuitem", { name: "Bookmark", exact: true }).click();
    await expect(download).toBeDisabled();
    const row = page.locator(".yomi-chapter-row").filter({has:download});
    await row.click({ button:"right" });
    const menu = page.getByRole("menu",{name:"Actions for Duplicate chapter B"});
    await expect(menu).toHaveAttribute("aria-busy","true");
    await expect(menu.locator("button:enabled")).toHaveCount(0);
    await menu.press("Escape");
    await expect(menu).toHaveCount(0);
    expect(state.queued).toEqual([]);
  } finally { release(); }
  await expect(download).toBeEnabled();
  await download.click();
  await expect.poll(() => state.queued).toEqual([13]);
});
test("library grid range follows the displayed order and bulk collections exclude hidden titles", async ({ page }) => {
  const state = await fixture(page);
  await page.getByRole("button", { name: "Library actions", exact: true }).click();
  await page.getByRole("button", { name: "Select books", exact: true }).click();
  await page.getByRole("button", { name: "Both copies", exact: true }).click();
  await page.getByRole("button", { name: "No downloads", exact: true }).click({ modifiers: ["Shift"] });
  await expect(page.getByRole("button", { name: "Device only", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("searchbox", { name: "Search library" }).fill("No downloads");
  await expect(page.getByRole("status").filter({ hasText: "2 hidden and excluded from actions" })).toBeVisible();
  await page.getByRole("button", { name: "Categories", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Bulk Categories" });
  await expect(dialog.getByText("Applying to 1 selected title", { exact: true })).toBeVisible();
  await dialog.getByRole("checkbox", { name: "Weekend shelf", exact: true }).check();
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => state.collectionWrites).toEqual([45]);
});
test("a list range stays keyboard operable and a filtered bulk download only uses visible titles", async ({ page }) => {
  const state = await fixture(page);
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await page.getByRole("button", { name: "List view", exact: true }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Library actions", exact: true }).click();
  await page.getByRole("button", { name: "Select books", exact: true }).click();
  await page.getByRole("button", { name: "Server only", exact: true }).press("Space");
  await page.getByRole("button", { name: "Both copies", exact: true }).press("Shift+Space");
  await expect(page.getByRole("button", { name: "No downloads", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("searchbox", { name: "Search library" }).fill("Device only");
  await page.getByRole("button", { name: "Download", exact: true }).click();
  await expect.poll(() => state.queued).toEqual([13, 14, 15]);
});
test("chapter ranges follow the filter and omit hidden chapters from bulk actions", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/manga/42");
  await page.getByRole("button", { name: "Select chapters", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select Read chapter A", exact: true }).check();
  await page.getByRole("checkbox", { name: "Select Selected chapter A", exact: true }).press("Shift+Space");
  await expect(page.getByRole("checkbox", { name: "Select Duplicate chapter B", exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Chapter search and filters" }).click();
  await chooseOption(page.getByLabel("Filter scanlator"), "A");
  await expect(page.getByRole("status").filter({ hasText: "1 hidden and excluded from actions" })).toBeVisible();
  await page.getByRole("button", { name: "Mark read", exact: true }).click();
  await expect.poll(() => state.chapters.find(({ id }) => id === 14)!.isRead).toBe(true);
  expect(state.chapters.find(({ id }) => id === 13)!.isRead).toBe(false);
});
test("history presents one latest entry from the complete chapter collection", async ({ page }) => {
  await fixture(page); await page.goto("/manga/42");
  await page.getByRole("button", { name: "Chapter search and filters" }).click();
  await page.getByRole("group", { name:"Filter chapter status" }).getByRole("button", { name:/^Unread/ }).click(); await chooseOption(page.getByLabel("Filter scanlator"), "A");
  await page.goto("/history"); await expect(page.getByRole("button", { name: /^Open next chapter after / })).toHaveCount(1);
  await expect(page.locator("article.yomi-history-row")).toHaveCount(1);
  await page.getByRole("button", { name: "Open next chapter after Selected chapter A", exact: true }).click();
  await expect(page).toHaveURL(/\/reader\/15$/);
});

test("ranked releases persist per title without hiding alternatives or retargeting an explicit open", async ({page}) => {
  await page.addInitScript(server => localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({
    [server]: { marker: "11111111-1111-4111-8111-111111111111" }
  })),first);
  await fixture(page);
  await page.goto("/manga/42");
  const filters = page.getByRole("button", {name:"Chapter search and filters"});
  await filters.click();
  await page.getByText("Preferred scanlators", {exact:true}).click();
  await page.locator(".release-order").getByRole("button",{name:"A",exact:true}).click();
  await page.locator(".release-order").getByRole("button",{name:"B",exact:true}).click();
  await expect(page.getByRole("link",{name:"Continue",exact:true})).toHaveAttribute("href","/reader/14");
  await page.reload();
  await expect(page.getByRole("link",{name:"Continue",exact:true})).toHaveAttribute("href","/reader/14");
  await page.getByRole("link",{name:/^Duplicate chapter B/}).click();
  await expect(page).toHaveURL(/reader\/13$/);
  await expect(page.getByRole("link",{name:"Next",exact:true})).toHaveAttribute("href","/reader/15");
});

test("next unread per selected book skips jobs already in the server queue", async ({ page }) => {
  const state = await fixture(page);
  await page.route("**/api/graphql", route => route.request().postDataJSON().operationName === "GetDownloadStatus"
    ? route.fulfill({ json: { data: { downloadStatus: { state: "RUNNING", queue: [{ chapter: { id: 13 } }] } } } })
    : route.fallback());
  await page.locator(".yomi-bookshelf").getByRole("link", { name: "Device only", exact: true }).click({ button: "right" });
  await chooseOption(page.getByRole("combobox", { name: "Unread chapters per book" }), "1");
  await page.getByRole("button", { name: "Download", exact: true }).click();
  await expect(page.getByText(/Download requests sent/)).toBeVisible();
  expect(state.queued).toEqual([14]);
});

test("bulk download reports a failed book and continues with the other visible title", async ({ page }) => {
  const state = await fixture(page);
  await page.route("**/api/graphql", route => {
    const { operationName, variables } = route.request().postDataJSON();
    return operationName === "GetMangaDetails" && variables.id === 44
      ? route.fulfill({ json: { errors: [{message: "Unavailable"}] } }) : route.fallback();
  });
  await page.locator(".yomi-bookshelf").getByRole("link", { name: "Both copies", exact: true }).click({ button: "right" });
  await page.getByRole("button", { name: "Device only", exact: true }).click();
  await page.getByRole("button", { name: "Download", exact: true }).click();
  await expect(page.getByText(/Couldn’t finish requesting downloads for 1/)).toBeVisible();
  expect(state.queued).toEqual([13, 14, 15]);
});

test("shuffled books retain their order after filtering and returning from a title", async ({ page }) => {
  await fixture(page);
  await chooseOption(page.getByRole("combobox", { name: "Sort library", exact: true }), "shuffle");
  const links = page.locator(".yomi-book");
  await expect(links).toHaveCount(4);
  const order = () => links.evaluateAll(nodes => nodes.map(node => node.getAttribute("aria-label")));
  const initial = await order();
  const search = page.getByRole("searchbox", { name: "Search library" });
  await search.fill("only");
  await expect(links).toHaveCount(2);
  expect(await order()).toEqual(initial.filter(title => title?.includes("only")));
  await search.fill("");
  await links.first().click();
  await expect(page).toHaveURL(/manga/);
  await page.goBack();
  await expect(links).toHaveCount(4);
  expect(await order()).toEqual(initial);
});

test("a partially selected collection has a distinct dash and stays reversible by keyboard", async ({ page }) => {
  // Seed before the initial fetch so a second reload cannot cancel the
  // preceding library identity check and leave a read-only snapshot.
  const { collectionWrites } = await fixture(page, undefined, true);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Library actions").click();
  await button("Select books").click();
  await button("Device only").click();
  await button("No downloads").click();
  await button("Categories").click();
  const box = page.getByRole("checkbox", { name: "Weekend shelf", exact: true });
  await expect(box).toHaveJSProperty("indeterminate", true);
  await expect(box).toHaveCSS("appearance", "none");
  const mark = () => box.evaluate(el => getComputedStyle(el, "::before").clipPath);
  expect(await mark()).toMatch(/^inset/);
  await box.press("Space");
  await expect(box).toBeChecked();
  expect(await mark()).toMatch(/^polygon/);
  await expect(box).toBeFocused();
  await page.keyboard.press("Escape");
  expect(collectionWrites).toEqual([]);
});

test("bulk requests acknowledge a delayed server and report a failed book separately",async({page},info)=>{
  await fixture(page);
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve});
  let count=0;
  await page.route("**/api/graphql",async r=>{
    const {operationName}=r.request().postDataJSON();
    if(operationName==="GetMangaDetails" && ++count===2){
      await gate;
      return r.fulfill({json:{errors:[{message:"Unavailable"}]}});
    }
    await r.fallback();
  });
  try {
    await page.locator(".yomi-bookshelf").getByRole("link",{name:"Both copies",exact:true}).click({button:"right"});
    await page.getByRole("button",{name:"Device only",exact:true}).click();
    await page.getByRole("button",{name:"Download",exact:true}).click();
    const progress=page.getByRole("progressbar",{name:"Requesting downloads"});
    await expect(progress).toHaveAttribute("value","1");
    await expect(progress).toHaveAttribute("max","2");
    await expect(progress).toBeInViewport();
    await page.screenshot({path:info.outputPath("09-library.png")});
    release();
    await expect(page.getByText(/Couldn’t finish requesting downloads for 1/)).toBeVisible();
    await expect(progress).toHaveCount(0);
  } finally {release()}
});

for(const list of [false,true]) test("invert visible preserves hidden books and leaves search alone, list="+list,async({page},info)=>{
  await page.setViewportSize({width:1024,height:768});
  const state=await fixture(page);
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  if(list){
    await button("Display").click();
    await button("List view").click();
    await page.keyboard.press("Escape");
  }
  await button("Library actions").click();
  await button("Select books").click();
  await button("Device only").click();
  const invert=button("Invert visible");
  await invert.click();
  await expect(button("Device only")).toHaveAttribute("aria-pressed","false");
  await expect(page.getByText("3 selected",{exact:true})).toBeVisible();
  await invert.press("Control+i");
  await expect(button("Device only")).toHaveAttribute("aria-pressed","true");
  const search=page.getByRole("searchbox",{name:"Search library"});
  await search.fill("No downloads");
  await search.press("Control+i");
  await expect(button("No downloads")).toHaveAttribute("aria-pressed","false");
  await invert.press("Enter");
  await expect(button("No downloads")).toHaveAttribute("aria-pressed","true");
  await expect(page.getByText(/1 hidden and excluded/)).toBeVisible();
  const dock=page.locator(".shelf-bulk");
  const bar=page.locator(".yomi-selection-bar");
  await expect(dock).toBeInViewport();
  const box=(await dock.boundingBox())!, top=(await bar.boundingBox())!;
  expect(Math.abs(box.x-top.x)).toBeLessThan(1);
  expect(Math.abs(box.width-top.width)).toBeLessThan(1);
  expect(box.height).toBeLessThan(85);
  await page.screenshot({path:info.outputPath("invert-library.png"),animations:"disabled"});
  await button("Categories").click();
  await page.keyboard.press("Control+i");
  await expect(page.getByText("Applying to 1 selected title",{exact:true})).toBeVisible();
  await page.keyboard.press("Escape");
  await search.fill("");
  await expect(button("Device only")).toHaveAttribute("aria-pressed","true");
  await expect(button("No downloads")).toHaveAttribute("aria-pressed","true");
  expect(state.collectionWrites).toEqual([]);
  expect(state.queued).toEqual([]);
});

test("chapter inversion resets the range anchor and never opens a selected chapter",async({page},info)=>{
  const state=await fixture(page);
  await page.goto("/manga/42");
  await page.getByRole("button",{name:"Select chapters",exact:true}).click();
  const first=page.getByRole("checkbox",{name:"Select Read chapter A",exact:true});
  await first.check();
  const flip=page.getByRole("button",{name:"Invert visible",exact:true});
  await flip.click();
  await expect(first).not.toBeChecked();
  await expect(page.locator(".yomi-chapter-check input:checked")).toHaveCount(3);
  await flip.press("Control+i");
  await expect(first).toBeChecked();
  await page.getByRole("checkbox",{name:"Select Special chapter A",exact:true}).press("Shift+Space");
  await expect(page.locator(".yomi-chapter-check input:checked")).toHaveCount(2);
  await page.screenshot({path:info.outputPath("invert-chapters.png"),animations:"disabled"});
  await expect(page).toHaveURL(/\/manga\/42$/);
  expect(state.queued).toEqual([]);
});

for(const [language,actions,select,groups] of [
  ["de","Bibliotheksaktionen","Bücher auswählen","Kategorien"],
  ["ru","Действия с библиотекой","Выбрать книги","Категории"],
  ["ja","ライブラリ操作","本を選択","カテゴリー"],
  ["en","Library actions","Select books","Categories"],
])test("mixed membership and bulk removal review remain cancellable · "+language,async({page},info)=>{
  const copy:typeof import("../../src/locales/collections/collections-en").default=(await import("../../src/locales/collections/collections-"+language)).default;
  const state=await fixture(page,undefined,true);
  await page.setViewportSize({width:1024,height:768});
  await page.goto("/settings/appearance");
  await chooseOption(page.locator("#appearance-language"),language);
  await expect(page.locator("html")).toHaveAttribute("lang",language);
  await page.goto("/library");
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await button(actions).press("Enter");
  // On a cold shelf the menu can open before the inventory enables selection.
  await expect(button(select)).toBeEnabled();
  await button(select).press("Enter");
  await button("Device only").press("Space");
  await button("No downloads").press("Space");
  const opener=button(groups);
  await opener.press("Enter");
  const dialog=page.getByRole("dialog",{name:copy.bulkTitle,exact:true});
  await expect(dialog.getByRole("checkbox",{name:"Weekend shelf"})).toHaveJSProperty("indeterminate",true);
  const remove=dialog.getByRole("button",{name:copy.bulkRemove,exact:true});
  await remove.press("Enter");
  const confirm=page.getByRole("alertdialog");
  await expect(confirm).toContainText(copy.bulkRemoveDetail);
  await expect(confirm.getByRole("button",{name:copy.bulkConfirm,exact:true})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(remove).toBeFocused();
  await page.setViewportSize({width:600,height:340});
  await expect(dialog).toBeInViewport({ratio:1});
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath("bulk-"+language+".png")});
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  expect(state.collectionWrites).toEqual([]);
});

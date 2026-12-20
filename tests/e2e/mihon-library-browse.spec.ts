import {desktopPreview} from "./fixtures/desktopPreview";
import { chooseOption } from "./fixtures/themedSelect";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mockSdk } from "../../src/api/graphql/mockSdk";
const backend = "http://127.0.0.1:45679";
async function fixture(page: Page, options: {
  hideLibrary?: boolean;
  bookmarkError?: boolean;
  search?: (source: string, query: string) => Promise<{ id: number; title: string }[]>;
} = {}) {
  const requests: { name: string; variables: any }[] = [];
  const books = [
    { id: 1, title: "Active story", unreadCount: 1, downloadCount: 1, sourceId: "a", status: "ONGOING", chapters: { totalCount: 3 } },
    { id: 2, title: "Finished publication", unreadCount: 3, downloadCount: 0, sourceId: "b", status: "COMPLETED", chapters: { totalCount: 3 } },
    { id: 3, title: "Caught up story", unreadCount: 0, downloadCount: 0, sourceId: "b", status: "ONGOING", chapters: { totalCount: 3 } },
  ].map((book) => ({ ...book, thumbnailUrl: null, lastReadChapter: null, categories: { nodes: [{ id: 1 }] } }));
  await page.addInitScript(({ backend, hide }) => {
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { serverBaseUrl: backend, mockMode: false, connectionStatus: "connected", experience: { hideLibraryEntries: hide }, themeMode: "light", colorPalette: "forest" } }));
  }, { backend, hide: !!options.hideLibrary });
  await page.route("**/api/graphql", async (route) => {
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    requests.push({ name, variables });
    let data: unknown;
    if (name === "GetCategories") data = { categories: { nodes: [{ id: 0, name: "Default", order: 0 }, { id: 1, name: "Weekends", order: 1 }] } };
    else if (name === "GetLibrary") data = { mangas: { nodes: books, pageInfo: { hasNextPage: false, endCursor: null } } };
    else if (name === "GetBookmarkedLibraryChapters") {
      if (options.bookmarkError) return route.fulfill({ json: { errors: [{ message: "Bookmarks unavailable" }] } });
      data = { chapters: { totalCount: 1, nodes: [{ id: 11, mangaId: 1 }], pageInfo: { hasNextPage: false, endCursor: null } } };
    } else if (name === "GetSources") data = { sources: { totalCount: 2, pageInfo: { hasNextPage: !variables.after, endCursor: variables.after ? null : "page2" }, nodes: [{ id: variables.after ? "fr" : "6247824327199706550", name: variables.after ? "French source" : "English source", lang: variables.after ? "fr" : "en", supportsLatest: true, isNsfw: false, isConfigurable: false, iconUrl: null, extension: { pkgName: "multi", isInstalled: true } }] } };
    else if (name === "GetSourceFilters") data = { aboutServer: { version: "v2.3.2243" }, source: { id: variables.id, name: "French source", filters: [] } };
    else if (name === "FetchSourceManga") {
      const { source, query, page } = variables.input;
      const mangas = options.search ? await options.search(source, query)
        : page === 1 ? [{ id: 1, title: "Active story", thumbnailUrl: null, inLibrary: true }]
          : [{ id: 8, title: "Undiscovered story", thumbnailUrl: null, inLibrary: false }];
      data = { fetchSourceManga: { hasNextPage: !options.search && page === 1, mangas } };
    }
    else if (name === "GetHistory") data = { chapters: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } };
    else {
      const method = (mockSdk as unknown as Record<string, (args: unknown) => Promise<unknown>>)[name];
      data = method ? await method(variables) : { __typename: "Query" };
    }
    await route.fulfill({ json: { data } }).catch((error) => {
      if (name !== "FetchSourceManga" || !options.search) throw error;
      // A deliberately delayed search may have been aborted by the browser.
    });
  });
  return requests;
}
const openFilters = async (page: Page) => { await page.getByRole("button", { name: "Filters", exact: true }).click(); };
test("library inclusion and exclusion combine, survive reload, and keep publication completion distinct", async ({ page }) => {
  await fixture(page); await page.goto("/library");
  await expect(page.locator(".yomi-book")).toHaveCount(3);
  await openFilters(page);
  await page.getByRole("button", { name: "Started reading: Yes", exact: true }).click();
  await expect(page.locator(".yomi-book")).toHaveCount(2);
  await page.getByRole("button", { name: "Read status: Unread", exact: true }).click();
  await expect(page.locator(".yomi-book")).toHaveCount(1);
  await expect(page.locator(".yomi-book")).toContainText("Active story");
  await page.getByRole("button", { name: "Read status: No unread", exact: true }).click();
  await expect(page.locator(".yomi-book")).toContainText("Caught up story");
  await page.reload(); await openFilters(page);
  await expect(page.getByRole("button", { name: "Read status: No unread", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await page.getByRole("button", { name: "Publication completed: Yes", exact: true }).click();
  await expect(page.locator(".yomi-book")).toContainText("Finished publication");
  await expect(page.locator(".yomi-book")).toHaveCount(1);
});
test("bookmark filter uses authoritative chapter membership and preserves filter on failure", async ({ page }) => {
  await fixture(page, { bookmarkError: true }); await page.goto("/library"); await openFilters(page);
  await page.getByRole("button", { name: "Bookmarked: Yes", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bookmarks couldn’t be checked" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry bookmarks" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Bookmarked: Yes", exact: true })).toHaveAttribute("aria-pressed", "true");
});
test("per-collection sort remembers separate choices", async ({ page }) => {
  await fixture(page); await page.goto("/library"); await openFilters(page);
  await page.getByRole("checkbox", { name: "Remember a separate sort order for each collection" }).check();
  await page.keyboard.press("Escape");
  await page.getByRole("combobox", { name: "Sort library", exact: true }).click();
  await page.getByRole("option", { name: "Total chapters", exact: true }).click();
  await page.getByRole("combobox", { name: "Collection", exact: true }).click();
  await page.getByRole("option", { name: "Default", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Sort library", exact: true })).toContainText("Title");
  await page.getByRole("combobox", { name: "Sort library", exact: true }).click();
  await page.getByRole("option", { name: "Date added", exact: true }).click();
  await page.getByRole("combobox", { name: "Collection", exact: true }).click();
  await page.getByRole("option", { name: "All books", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Sort library", exact: true })).toContainText("Total chapters");
});
test("source pagination includes multi-language children and preserves pin and last-used actions", async ({ page }) => {
  const requests = await fixture(page); await page.goto("/browse/sources");
  await expect(page.getByRole("link", { name: "Browse French source", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Pin French source", exact: true }).click();
  await expect(page.getByRole("region", { name: "Pinned sources", exact: true })).toContainText("French source");
  await page.getByRole("link", { name: "Latest from French source", exact: true }).click();
  await expect(page.getByRole("button", { name: "Latest", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => requests.filter((request) => request.name === "FetchSourceManga").map((request) => request.variables.input.type)).toEqual(["LATEST"]);
  await page.getByRole("link", { name: "Back to sources" }).click();
  await expect(page.getByRole("region", { name: "Last used source" })).toContainText("French source");
  await page.reload();
  await expect(page.getByRole("region", { name: "Pinned sources", exact: true })).toContainText("French source");
});
test("a hidden library-only result page can still advance to new books", async ({ page }) => {
  await fixture(page, { hideLibrary: true }); await page.goto("/browse/fr");
  await expect(page.getByRole("heading", { name: "These books are already in your library" })).toBeVisible();
  await page.getByRole("button", { name: "Next Page", exact: true }).click();
  await expect(page.getByRole("link", { name: "Undiscovered story", exact: true })).toBeVisible();
});
test("global search honors the same hide-library preference", async ({ page }) => {
  await fixture(page, { hideLibrary: true }); await page.goto("/browse/search?q=story");
  await expect(page.getByRole("heading", { name: "Global search" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Searched 2 sources" })).toBeVisible();
  await expect(page.getByRole("link").filter({ hasText: "Active story" })).toHaveCount(0);
});

test("global search shows fast results and cancels the earlier query when a slow source is still pending", async ({ page }) => {
  let releaseSlow!: () => void;
  const slowResponse = new Promise<void>((resolve) => { releaseSlow = resolve; });
  const requests = await fixture(page, { search: async (source, query) => {
    if (source === "fr" && query === "first") {
      await slowResponse;
      return [{ id: 8, title: "Obsolete result" }];
    }
    return source === "fr" ? [{ id: 10, title: `${query} result from French source` }]
      : [{ id: 9, title: `${query} result from English source` }];
  } });
  try {
    await page.goto("/browse/search?q=first");
    const first = page.getByRole("link").filter({ hasText: "first result from English source" });
    await expect(first).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "1 of 2 sources finished" })).toBeVisible();
    await expect.poll(() => requests.some(({ name, variables }) => name === "FetchSourceManga" && variables.input.source === "fr")).toBe(true);
    const aborted = page.waitForEvent("requestfailed", (request) => request.url().endsWith("/api/graphql")
      && request.postDataJSON()?.variables?.input?.query === "first" && request.postDataJSON()?.variables?.input?.source === "fr");
    await page.getByRole("textbox", { name: "Search manga title globally" }).fill("second");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await aborted;
    releaseSlow();
    await expect(page.getByRole("link").filter({ hasText: "second result from English source" })).toBeVisible();
    await expect(page.getByRole("link").filter({ hasText: "second result from French source" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Searched 2 sources" })).toBeVisible();
    await expect(page.getByText("Obsolete result")).toHaveCount(0);
    await expect(first).toHaveCount(0);
  } finally { releaseSlow(); }
});

test("global search applies the language filter before calling extensions", async ({ page }) => {
  const requests = await fixture(page);
  await page.goto("/browse/search");
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await page.getByRole("textbox", { name: "Search manga title globally" }).fill("story");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Searched 1 source for" })).toBeVisible();
  expect(requests.filter(({ name }) => name === "FetchSourceManga").map(({ variables }) => variables.input.source)).toEqual(["6247824327199706550"]);
  const result = page.getByRole("link").filter({ hasText: "Active story" });
  await result.click();
  await page.getByRole("link", { name: "Back to search", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Searched 1 source for" })).toBeVisible();
  await expect(result).toBeFocused();
  await page.getByRole("button", { name: "Sources: All", exact: true }).click();
  await page.getByRole("checkbox", { name: /French source/ }).check();
  await expect(page.getByRole("status").filter({ hasText: "No sources match the current filters." })).toBeVisible();
  expect(requests.filter(({ name }) => name === "FetchSourceManga")).toHaveLength(1);
});
test("filter sheet fits a narrow viewport and supports keyboard dismissal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await fixture(page); await page.goto("/library"); await openFilters(page);
  await expect(page.getByRole("button", { name: "Publication completed: Yes", exact: true })).toBeVisible();
  const bounds = await page.getByRole("region", { name: "Filters", exact: true }).boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0); expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Publication completed: Yes", exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Filters", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: "Filters", exact: true })).toHaveAttribute("aria-expanded", "false");
  expect((await new AxeBuilder({ page }).include(".yomi-library-tools").analyze()).violations).toEqual([]);
});

test("Discover submits only pinned sources and preserves the query on reload", async ({ page }) => {
  const requests = await fixture(page, { search: async (source, query) => [{ id: 9, title: query + source }] });
  await page.goto("/browse/sources");
  await page.getByRole("button", { name: "Pin French source" }).click();
  await page.getByRole("combobox", { name: "Search in" }).click();
  await page.getByRole("option", { name: "Pinned sources" }).click();
  await page.getByLabel("Search titles").fill("Rain & snow");
  expect(requests.filter(r => r.name === "FetchSourceManga")).toHaveLength(0);
  await page.getByLabel("Search titles").press("Enter");
  await expect(page.getByText("Rain & snowfr", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Rain & snowfr", { exact: true })).toBeVisible();
  expect(requests.filter(r => r.name === "FetchSourceManga").map(r => r.variables.input.source)).toEqual(["fr", "fr"]);
});

test("Discover narrows the directory without searching providers and opens a single catalog", async ({ page }) => {
  const requests = await fixture(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/browse/sources");
  await page.getByLabel("Filter sources").fill("French");
  await expect(page.getByRole("link", { name: "Browse French source" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Browse English source" })).toHaveCount(0);
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole("combobox", { name: "Search in" }).click();
  await page.getByRole("option", { name: "French source · FR" }).click();
  await page.getByLabel("Search titles").fill("Moon & stars");
  await page.getByLabel("Search titles").press("Enter");
  await expect(page).toHaveURL(/browse\/fr\?query=Moon\+%26\+stars/);
  await expect.poll(() => requests.filter(r => r.name === "FetchSourceManga").map(r => r.variables.input.source)).toEqual(["fr"]);
});

test("removing the last pinned source never broadens a pending search", async ({ page }) => {
  const requests = await fixture(page);
  await page.goto("/browse/sources");
  await page.getByRole("button", { name: "Pin French source" }).click();
  await page.getByRole("combobox", { name: "Search in" }).click();
  await page.getByRole("option", { name: "Pinned sources" }).click();
  await page.getByLabel("Search titles").fill("Moon");
  await page.getByRole("button", { name: "Unpin French source" }).click();
  await expect(page.getByRole("button", { name: "Search", exact: true })).toBeDisabled();
  await expect(page.getByText("Choose another source to search.")).toBeVisible();
  expect(requests.some(r => r.name === "FetchSourceManga")).toBe(false);
});

test("a failed source leaves results readable and can recover on retry", async ({ page }) => {
  await fixture(page, { search: async source => [{ id: 9, title: "Rain " + source }] });
  let fail = true;
  await page.route("**/api/graphql", route => {
    if (fail && route.request().postDataJSON()?.variables?.input?.source === "fr") {
      return route.fulfill({ json: { errors: [{ message: "Source unavailable" }] } });
    }
    return route.fallback();
  });
  await page.goto("/browse/search?q=Rain");
  await expect(page.getByText("Rain 6247824327199706550")).toBeVisible();
  await expect(page.getByText("Some sources failed during search.")).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Retry search" }).click();
  await expect(page.getByText("Rain fr", { exact: true })).toBeVisible();
  await expect(page.getByText("Some sources failed during search.")).toHaveCount(0);
});

test("Discover scope supports keyboard selection, Escape and return to all sources", async ({ page }) => {
  await fixture(page);
  await page.goto("/browse/sources");
  const trigger = page.getByRole("combobox", { name: "Search in" });
  await trigger.press("Enter");
  await expect(page.getByRole("option", { name: "Pinned sources" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await expect(page.getByRole("option", { name: "All sources" })).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("option", { name: "French source · FR" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(trigger).toContainText("French source");
  await trigger.click();
  await page.getByRole("option", { name: "All sources" }).click();
  await expect(trigger).toHaveText("All sources");
});

test("source and status tabs preserve search and never become writable collections", async ({ page }) => {
  const requests = await fixture(page);
  await page.goto("/library");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await chooseOption(page.getByRole("combobox", { name: "Group tabs by" }), "source");
  await page.getByLabel("Unread badges on covers").uncheck();
  await page.keyboard.press("Escape");
  await expect(page.locator(".yomi-unread-badge")).toHaveCount(0);
  await page.getByRole("button", { name: "Source b", exact: true }).click();
  await expect(page.locator(".yomi-book")).toHaveCount(2);
  await page.getByRole("searchbox", { name: "Search library" }).fill("collection:Weekends -status:completed");
  await expect(page.locator(".yomi-book")).toHaveText(/Caught up story/);
  await page.getByRole("button", { name: "Choose update scope" }).click();
  await expect(page.getByText("Check the whole library?")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await chooseOption(page.getByRole("combobox", { name: "Group tabs by" }), "status");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Ongoing", exact: true }).click();
  await expect(page.locator(".yomi-book")).toHaveCount(2);
  await chooseOption(page.getByRole("combobox", { name: "Collection", exact: true }), "1");
  await expect(page.getByRole("button", { name: "Weekends", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(requests.filter(r => /UpdateMangaCategories|UpdateLibrary/.test(r.name))).toHaveLength(0);
  await page.reload();
  await expect(page.locator(".yomi-book")).toHaveCount(3);
  await expect(page.locator(".yomi-unread-badge")).toHaveCount(0);
});

test("collection filters survive reload and toggling the mode restores the global choices", async ({ page }) => {
  await fixture(page);
  await page.goto("/library");
  await openFilters(page);
  const mode = page.getByRole("checkbox", { name: /Remember separate reading/ });
  await page.getByRole("button", { name: "Read status: No unread" }).click();
  await mode.check();
  await page.keyboard.press("Escape");
  const picker = page.getByRole("combobox", { name: "Collection", exact: true });
  await chooseOption(picker, "1");
  await expect(page.locator(".yomi-book")).toHaveCount(3);
  await openFilters(page);
  await page.getByRole("button", { name: "Downloaded: Yes" }).click();
  await page.keyboard.press("Escape");
  await chooseOption(picker, "0");
  await openFilters(page);
  await page.getByRole("button", { name: "Publication completed: Yes" }).click();
  await page.reload();
  await expect(page.locator(".yomi-book")).toHaveText(/Caught up story/);
  await chooseOption(picker, "1");
  await expect(page.locator(".yomi-book")).toHaveText(/Active story/);
  await openFilters(page);
  await mode.uncheck();
  await expect(page.locator(".yomi-book")).toHaveText(/Caught up story/);
  await mode.check();
  await page.keyboard.press("Escape");
  await chooseOption(picker, "0");
  await openFilters(page);
  await expect(page.getByRole("button", { name: "Publication completed: Yes" })).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem("yomikura-settings")!);
    stored.state.activeProfileId = "other";
    stored.state.profiles = [{id: "other", name: "Other", url: stored.state.serverBaseUrl}];
    localStorage.setItem("yomikura-settings", JSON.stringify(stored));
  });
  await page.reload();
  await chooseOption(picker, "1");
  await expect(page.locator(".yomi-book")).toHaveCount(3);
});

test("narrow grouping and advanced search help stay inside the viewport", async ({ page }) => {
  await page.setViewportSize({width: 360, height: 720});
  await fixture(page);
  await page.goto("/library");
  await page.getByRole("button", { name: "Display", exact: true }).click();
  await chooseOption(page.getByRole("combobox", { name: "Group tabs by" }), "tracking");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Tracking unknown", exact: true }).click();
  await expect(page.locator(".yomi-book")).toHaveCount(3);
  await openFilters(page);
  await page.getByText("Search tips", {exact:true}).click();
  await expect(page.getByText(/Repeat a field/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("Global search allows reviewing just the pinned sources before submit", async ({page}) => {
  const requests = await fixture(page, {search: async () => []});
  await page.goto("/browse/sources");
  await page.getByRole("button", { name: "Pin French source" }).click();
  await expect(page.getByRole("button", { name: "Unpin French source" }).first()).toBeVisible();
  await page.goto("/browse/search");
  const input = page.getByRole("textbox", {name:"Search manga title globally"});
  await input.fill("Moon");
  await page.getByRole("button", {name: "Pinned only", exact:true}).click();
  expect(requests.some(r => r.name === "FetchSourceManga")).toBe(false);
  await input.press("Enter");
  const matches = page.locator(".room-search-progress details");
  await matches.locator("summary").click();
  await expect(matches.locator("p")).toHaveText("French source");
  expect(requests.filter(r => r.name === "FetchSourceManga").map(r => r.variables.input.source)).toEqual(["fr"]);
});

test("removing an active filter keeps other restrictions, the query and keyboard focus", async ({ page }) => {
  await fixture(page);
  await page.goto("/library");
  const search = page.getByRole("searchbox", {name:"Search library"});
  await search.fill("story");
  await openFilters(page);
  await page.getByRole("button", { name:"Downloaded: Yes" }).click();
  await page.getByRole("button", { name:"Read status: No unread" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".yomi-book")).toHaveCount(0);
  const list = page.getByRole("group", {name:"Active library filters"});
  const download = list.getByRole("button", {name:"Remove filter Downloaded"});
  const read = list.getByRole("button", {name:"Remove filter No unread"});
  await download.press("Enter");
  await expect(read).toBeFocused();
  await expect(page.locator(".yomi-book")).toHaveText(/Caught up story/);
  await read.press("Enter");
  await expect(page.getByRole("button", {name:"Filters",exact:true})).toBeFocused();
  await expect(list).toHaveCount(0);
  await expect(search).toHaveValue("story");
  await expect(page.locator(".yomi-book")).toHaveCount(2);
});

test("tablet Book Details keeps all rating stars and chapter actions together", async ({page}) => {
  await page.setViewportSize({width:1024,height:768});
  await page.addInitScript(() => localStorage.setItem("yomikura-settings", JSON.stringify({version:0,state:{mockMode:true}})));
  await page.route("**/api/graphql", route=>route.abort());
  await page.goto("/manga/10002");
  await expect(page.locator(".room-rating button")).toHaveCount(5);
  await page.evaluate(()=>document.fonts.ready);
  for (const selector of [".room-rating button",".folio-tabs button"]) {
    const row = page.locator(selector);
    await expect(row.first()).toBeVisible();
    const offsets = await row.evaluateAll(elements=>elements.map(e=>e.getBoundingClientRect().top));
    expect(Math.max(...offsets) - Math.min(...offsets)).toBeLessThan(3);
  }
});

for(const width of [1024,1440])test("smart collections preview, reopen and remove only their rules at "+width,async({page},info)=>{
  await page.setViewportSize({width,height:width===1024?768:900});
  await page.addInitScript(({backend,width})=>{
    localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({[backend]:{marker:"11111111-1111-4111-8111-111111111111"}}));
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{serverBaseUrl:backend,connectionStatus:"connected",mockMode:false,themeMode:width===1024?"light":"dark",colorPalette:width===1024?"forest":"ember"}}));
  },{backend,width});
  const calls=await fixture(page);
  await page.goto("/library");
  const books=page.locator(".yomi-bookshelf .yomi-book");
  await expect(books).toHaveCount(3);
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const open=async()=>{
    await button("Library actions").press("Enter");
    await button("Smart collections").press("Enter");
  };
  await open();
  const panel=page.getByRole("dialog",{name:"Smart collections"});
  await expect(panel.getByLabel("Collection name")).toBeFocused();
  await button("Weekend reading").click();
  await expect(panel.getByLabel("Minimum unread")).toHaveValue("10");
  await expect(panel.getByRole("status")).toContainText("0 books shown");
  await button("Back after 60 days").click();
  await expect(panel.getByLabel("Days since last read")).toHaveValue("60");
  await button("Nearly finished").click();
  await expect(panel.getByRole("status")).toContainText("1 book shown");
  await panel.getByLabel("Collection name").fill("Almost finished");
  await panel.getByLabel("Maximum unread").fill("3");
  await panel.getByLabel("Finished series only").check();
  await expect(panel.locator("li")).toHaveText(["Finished publication"]);
  await page.screenshot({path:info.outputPath("smart-"+width+".png"),animations:"disabled"});
  await button("Save and view").press("Enter");
  await expect(panel).toHaveCount(0);
  await expect(books).toHaveCount(1);
  await expect(books.first()).toContainText("Finished publication");
  await page.reload();
  await expect(books).toHaveCount(3);
  await page.getByRole("combobox",{name:"Collection",exact:true}).click();
  await page.getByRole("option",{name:"Almost finished",exact:true}).click();
  await expect(books).toHaveCount(1);
  await open();
  await panel.getByLabel("Minimum unread").fill("4");
  await expect(button("Save and view")).toBeDisabled();
  await panel.getByLabel("Minimum unread").fill("1");
  await panel.getByLabel("Finished series only").uncheck();
  await panel.getByLabel("Collection name").fill("Weekend");
  await button("Save and view").click();
  await expect(books).toHaveCount(2);
  await open();
  await panel.getByText("Remove collection",{exact:true}).click();
  await expect(panel.getByRole("button",{name:"Cancel"})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeVisible();
  await panel.getByText("Remove collection",{exact:true}).click();
  await panel.getByText("Remove collection",{exact:true}).click();
  await expect(panel).toHaveCount(0);
  await expect(books).toHaveCount(3);
  expect(calls.filter(c=>/Category|UpdateManga|DeleteManga/.test(c.name))).toEqual([]);
});

for (const noLocks of [false,true]) test("a concurrent edit cannot silently overwrite smart rules or expose them in Incognito, no locks="+noLocks,async({page,context})=>{
  if(noLocks)await context.addInitScript(()=>Object.defineProperty(navigator,"locks",{value:undefined}));
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true}})));
  await page.route("**/api/graphql",r=>r.abort());
  await page.goto("/library");
  const btn=(name:string)=>page.getByRole("button",{name,exact:true});
  const open=async()=>{
    await btn("Library actions").click();
    await btn("Smart collections").click();
  };
  await open();
  const panel=page.getByRole("dialog",{name:"Smart collections"});
  await panel.getByLabel("Collection name").fill("Private shelf");
  await btn("Save and view").click();
  await expect(panel).toHaveCount(0);
  await open();
  await panel.getByLabel("Collection name").fill("Stale draft");
  const peer=await context.newPage();
  await peer.route("**/api/graphql",r=>r.abort());
  await peer.goto("/library");
  const press=async(name:string)=>peer.getByRole("button",{name,exact:true}).click();
  await press("Library actions");
  await press("Smart collections");
  const other=peer.getByRole("dialog",{name:"Smart collections"});
  await other.getByRole("button",{name:"Private shelf",exact:true}).click();
  await other.getByLabel("Collection name").fill("Newer selection");
  await press("Save and view");
  await expect(other).toHaveCount(0);
  await peer.close();
  await expect(panel.getByRole("alert")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(btn("Newer selection")).toBeVisible();
  await page.locator(".yomi-incognito-switch:visible").first().click();
  await expect(btn("Newer selection")).toHaveCount(0);
  await btn("Library actions").click();
  await expect(btn("Smart collections")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.locator(".yomi-incognito-switch:visible").first().click();
  await expect(btn("Newer selection")).toBeVisible();
});

test("privacy curtain protects smart names in the picker and restores keyboard focus",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true,experience:{privacyCurtain:true}}})));
  await page.route("**/api/graphql",r=>r.abort());
  await page.goto("/library");
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await button("Library actions").click();
  await button("Smart collections").click();
  const editor=page.getByRole("dialog",{name:"Smart collections",exact:true});
  await editor.getByLabel("Collection name").fill("Quiet mornings");
  await button("Save and view").click();
  await expect(editor).toHaveCount(0);
  const picker=page.getByRole("combobox",{name:"Collection",exact:true});
  await picker.press("Enter");
  const option=page.getByRole("option",{name:"Quiet mornings",exact:true});
  await expect(option).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new Event("blur")));
  await expect(page.locator(".yomi-privacy-curtain")).toBeVisible();
  await expect(option).toHaveCount(0);
  await expect(page.locator(".yomi-privacy-content[inert] #collection-menu")).toBeHidden();
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(option).toBeVisible();
  await expect(page.locator("#collection-menu input")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(picker).toBeFocused();
});

for (const dismiss of ["Escape","Close"]) test("smart editor recovers from a temporary storage denial without a page reload via "+dismiss,async({page})=>{
  await page.addInitScript(()=>{
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true}}));
    const open=indexedDB.open.bind(indexedDB);
    indexedDB.open=(name,version)=>{
      if(name==="yomikura-smart-shelves"&&!sessionStorage.getItem("storage-ready"))throw new Error("blocked");
      return open(name,version);
    };
    Object.defineProperty(window,"BroadcastChannel",{value:class {constructor(){throw new Error("blocked")}}});
  });
  await page.route("**/api/graphql",r=>r.abort());
  await page.goto("/library");
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const open=async()=>{await button("Library actions").click();await button("Smart collections").click()};
  await open();
  const editor=page.getByRole("dialog",{name:"Smart collections",exact:true});
  await expect(editor.getByRole("alert")).toBeVisible();
  await expect(editor.getByRole("button",{name:"Close"})).toBeFocused();
  await page.evaluate(()=>sessionStorage.setItem("storage-ready","1"));
  if (dismiss==="Escape") await page.keyboard.press("Escape");
  else await editor.getByRole("button",{name:"Close"}).click();
  await expect(editor).toHaveCount(0);
  await expect(button("Library actions")).toBeFocused();
  await open();
  await expect(editor.getByLabel("Collection name")).toBeFocused();
  await editor.getByLabel("Collection name").fill("Recovered");
  await button("Save and view").click();
  await expect(button("Recovered")).toBeVisible();
});

for(const desktop of [false,true])test("smart chapter rules combine only complete lists and consecutive device copies · Desktop "+desktop,async({page},info)=>{
  if(desktop)await desktopPreview(page,1024,768,"dark");
  else await page.setViewportSize({width:1280,height:800});
  const marker="11111111-1111-4111-8111-111111111111";
  await page.addInitScript(({backend,marker})=>{
    localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({[backend]:{marker}}));
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{activeProfileId:"default",serverBaseUrl:backend,connectionStatus:"connected",mockMode:false,themeMode:"light",colorPalette:"forest"}}));
  },{backend,marker});
  const calls=await fixture(page);
  await page.goto("/library");
  const books=page.locator(".yomi-bookshelf .yomi-book");
  await expect(books).toHaveCount(3);
  await page.evaluate(async({backend,marker})=>{
    const scope=JSON.stringify([backend,marker]);
    const open=(name:string)=>new Promise<IDBDatabase>((resolve,reject)=>{
      const req=indexedDB.open(name);
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
    const db=await open("yomikura-library-metadata-v1");
    const copies=await open("yomikura-offline");
    const mangaTitle="Active story";
    const rows=[1,2,4].map((chapterNumber,i)=>({chapterNumber,name:"Chapter "+chapterNumber,sourceOrder:i+1,id:i+9,
      pageCount:1,mangaId:1,mangaTitle,serverBaseUrl:backend,libraryId:marker,cacheKey:backend+"::"+(i+9)+"::library:"+marker,
      pages:["original"+i],cachedUrls:["copy"+i],totalSizeBytes:10,cachedAt:10}));
    const put=async(database:IDBDatabase,store:string,items:unknown[])=>new Promise<void>((resolve,reject)=>{
      const tx=database.transaction(store,"readwrite");
      for(const item of items)tx.objectStore(store).put(item);
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error);
    });
    await put(db,"snapshots",[
      {key:JSON.stringify([scope,"manga:1"]),value:{manga:{id:1,title:mangaTitle,sourceId:"a",chapters:{nodes:rows}}}},
      {key:JSON.stringify([scope,"manga:2"]),value:{manga:{id:2,title:"Finished publication",sourceId:"b",chapters:{nodes:[rows[0],rows[2]]}}}},
    ]);
    await put(copies,"chapters",rows.slice(0,2));
    db.close();copies.close();
  },{backend,marker});
  await page.reload();
  await expect(books).toHaveCount(3);
  const btn=(name:string)=>page.getByRole("button",{name,exact:true});
  await btn("Library actions").click();
  await btn("Smart collections").click();
  const editor=page.getByRole("dialog",{name:"Smart collections"});
  await editor.getByLabel("Collection name").fill("Travel shelf");
  await editor.getByLabel("Possible gaps in chapter numbers").check();
  await expect(editor.getByText(/Checked 1 of 3/)).toBeVisible();
  await editor.getByLabel("2 or more consecutive chapters on this device").check();
  await expect(editor.locator("li")).toHaveText(["Active story"]);
  await page.screenshot({path:info.outputPath("rules.png")});
  await btn("Save and view").click();
  await expect(books).toHaveCount(1);
  await expect(books).toContainText("Active story");
  await expect(page.getByText(/Checked 1 of 3/)).toBeVisible();
  await page.reload();
  await expect(books).toHaveCount(3);
  await page.getByRole("combobox",{name:"Collection",exact:true}).click();
  await page.getByRole("option",{name:/Travel shelf/}).click();
  await expect(books).toHaveCount(1);
  expect(calls.filter(c=>["GetMangaDetails","GetReadingChapters"].includes(c.name))).toHaveLength(0);
});

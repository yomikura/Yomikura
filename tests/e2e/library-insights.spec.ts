import { expect, test, type Page } from "@playwright/test";
import { desktopPreview } from "./fixtures/desktopPreview";
import { translations } from "../../src/locales/translations";
import AxeBuilder from "@axe-core/playwright";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chooseOption } from "./fixtures/themedSelect";
test.use({ serviceWorkers: "block" });
const server = "http://127.0.0.1:45677";
async function fixture(page: Page, options: { incomplete?: boolean; rejectOrder?: boolean; light?: boolean; language?: string } = {}) {
  await page.clock.setFixedTime(new Date("2026-10-10T12:00:00Z"));
  const categories = [{ id: 1, name: "Reading", order: 1 }, { id: 2, name: "Favorites", order: 2 }];
  const book = { id: 10001, title: "Weekly Lantern", thumbnailUrl: "/demo/paper-garden.webp", status: "ONGOING", genre: ["Fantasy"], unreadCount: 40, downloadCount: 3, lastReadChapter: { id: 20001 }, chapters: { totalCount: 100 }, trackRecords: { totalCount: 1 }, categories: { nodes: [{ id: 1, name: "Reading" }] } };
  const books = [book, { ...book, id: 10002, title: "Finished Garden", status: "COMPLETED", chapters: { totalCount: 20 }, unreadCount: 0, downloadCount: 0, trackRecords: { totalCount: 0 }, categories: { nodes: [{ id: 2, name: "Favorites" }] } }];
  const samples: number[] = [], moves: unknown[] = [];
  await page.addInitScript(({ server, light, language }) => { localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { language, serverBaseUrl: server, mockMode: false, connectionStatus: "connected", themeMode: light ? "light" : "dark", colorPalette: light ? "moonstone" : "ember", profiles: [{ id: "one", name: "Reading library", url: server }], activeProfileId: "one" } })); }, { server, light: options.light, language: options.language ?? "en" });
  await page.route("**/api/graphql", async (route) => {
    const { operationName, query, variables = {} } = route.request().postDataJSON(), name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1]; let data: unknown;
    if (name === "GetLibraryInsights" || name === "GetLibrary") data = { mangas: { nodes: options.incomplete ? [book] : books, totalCount: 2, pageInfo: { hasNextPage: !!options.incomplete, endCursor: options.incomplete ? "repeated" : null } } };
    else if (name === "GetReleaseSample") { samples.push(variables.id); data = { chapters: { nodes: ["2026-10-08", "2026-10-01", "2026-09-24", "2026-09-17"].map((date, index) => ({ chapterNumber: 4 - index, uploadDate: `${date}T08:00:00Z` })) } }; }
    else if (name === "GetUpdates") data = { chapters: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ id: 20001, mangaId: 10001, name: "Chapter 4", chapterNumber: 4, isRead: false, lastPageRead: 3, pageCount: 20, isDownloaded: true, fetchedAt: "2026-10-10T11:00:00Z", uploadDate: "2026-10-08T08:00:00Z", scanlator: "Original source", manga: { ...book, inLibraryAt: "2026-01-01T00:00:00Z" } }] } };
    else if (name === "GetCategories") data = { categories: { nodes: [{ id: 0, name: "Default", order: 0 }, ...categories] } };
    else if (name === "UpdateCategoryOrder") { moves.push(variables.input); if (!options.rejectOrder) { const index = categories.findIndex((item) => item.id === variables.input.id); const [item] = categories.splice(index, 1); categories.splice(variables.input.position - 1, 0, item); categories.forEach((item, index) => item.order = index + 1); } data = { updateCategoryOrder: { categories } }; }
    else { const method = (mockSdk as unknown as Record<string, (value: unknown) => Promise<unknown>>)[name]; data = method ? await method(variables) : { __typename: "Query" }; }
    await route.fulfill({ json: { data } });
  });
  return { samples, moves, categories };
}
test("statistics use the entire library and keep server and device counts separate", async ({ page }) => {
  await fixture(page); await page.goto("/statistics"); const grid = page.locator("dl");
  await expect(grid.locator("div").filter({ has: page.getByText("Unread chapters", {exact:true}) }).locator("dd")).toHaveText("40");
  await expect(grid.locator("div").filter({ has: page.locator("dt", { hasText: "Chapters read" }) }).locator("dd")).toHaveText("80");
  await expect(grid.locator("div").filter({ has: page.locator("dt", { hasText: "Saved on the server" }) }).locator("dd")).toHaveText("3");
  await expect(grid.locator("div").filter({ has: page.locator("dt", { hasText: "Saved on this device" }) }).locator("dd")).toHaveText("0");
  await expect(grid.locator("div").filter({ has: page.getByText("Books in Reading", { exact: true }) }).locator("dd")).toHaveText("1");
  await expect(grid.locator("div").filter({ has: page.getByText("Books in Completed", { exact: true }) }).locator("dd")).toHaveText("1");
});
test("calendar estimates are selectable, filterable and exclude completed publications", async ({ page }) => {
  await page.setViewportSize({width:1440,height:900});
  const data = await fixture(page); await page.goto("/upcoming"); const day = page.getByRole("button", { name: /Thursday, October 15, 2026, Estimated releases · 1/ });
  await day.click(); await expect(day).toHaveAttribute("aria-pressed", "true"); await expect(page.getByRole("link", { name: /Weekly Lantern Estimated/ })).toBeVisible(); expect(data.samples).toEqual([10001]);
  for(const width of [1440,1024]){
    await page.setViewportSize({width,height:width===1440?900:768});
    const release=page.getByRole("link",{name:/Weekly Lantern Estimated/});
    await expect(release).toBeInViewport();
    const grid=await page.locator(".room-calendar").boundingBox();
    const result=await release.boundingBox();
    expect(result!.x).toBeGreaterThan(grid!.x+grid!.width);
    expect(await release.locator(".yomi-row-copy").evaluate(n=>n.clientWidth)).toBeGreaterThan(160);
    expect(await release.locator("p").evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
  }
  await page.getByText("Filter collections", { exact: true }).click(); await page.getByRole("button", { name: "Reading: Any", exact: true }).click(); await page.getByRole("button", { name: "Reading: Include", exact: true }).click();
  await expect(page.getByText(/0 of 0 eligible books checked/)).toBeVisible(); await expect(page.getByRole("link", { name: /Weekly Lantern Estimated/ })).toHaveCount(0);
});
test("an incomplete library never becomes a false statistics total", async ({ page }) => {
  await fixture(page, { incomplete: true }); await page.goto("/statistics"); await expect(page.getByRole("alert")).toContainText("complete library couldn’t be loaded");
  await expect(page.getByRole("alert")).not.toContainText("progress are safe");
  await expect(page.getByRole("alert").getByRole("button",{name:"Retry"})).toBeVisible(); await expect(page.locator("dl")).toHaveCount(0);
});
test("updates show partial progress and truthful server availability", async ({ page }) => {
  await fixture(page); await page.goto("/updates");
  await page.getByRole("button", { name: /Show chapters for/ }).click();
  await expect(page.getByText("Page 4 of 20", { exact: true })).toBeVisible(); await expect(page.getByText("On server", { exact: true })).toBeVisible(); await expect(page.getByText("On this device", { exact: true })).toHaveCount(0);
});

test.describe("Updates across a local clock change", () => {
  test.use({ timezoneId: "America/New_York" });
  test("local day labels roll over and empty filters preserve pagination", async ({ page }) => {
    await fixture(page);
    await page.clock.install({ time: new Date("2026-03-09T03:59:00Z") });
    await page.route("**/api/graphql", async (route) => {
      const request = route.request().postDataJSON();
      const entry = (id: number, title: string, fetchedAt: string, isRead = false) => ({
        id, name: "Chapter 1", chapterNumber: 1, mangaId: id, isRead, lastPageRead: 0, pageCount: 3, isDownloaded: false,
        fetchedAt, uploadDate: fetchedAt, manga: { id, title, inLibraryAt: "2026-01-01T00:00:00Z" },
      });
      if (request.operationName === "GetUpdates") {
        const older = !!request.variables?.after;
        const nodes = older ? [entry(10003, "Older finished title", "2026-03-01T16:00:00Z", true)] : [
          entry(10001, "Sunday after midnight", "2026-03-08T05:15:00Z"),
          entry(10002, "Late Saturday", "2026-03-08T04:40:00Z"),
        ];
        await route.fulfill({ json: { data: { chapters: { nodes, pageInfo: { hasNextPage: !older, endCursor: older ? null : "older" } } } } });
      } else await route.fallback();
    });
    await page.goto("/updates");
    const group = (name: string) => page.getByRole("region", { name, exact: true });
    await expect(group("Today")).toContainText("Sunday after midnight");
    await expect(group("Yesterday")).toContainText("Late Saturday");
    await page.clock.fastForward(70_000);
    await expect(group("Yesterday")).toContainText("Sunday after midnight");
    await expect(group("Last 7 days")).toContainText("Late Saturday");
    await page.getByRole("button", {name: /^Release filters/}).click();
    await chooseOption(page.getByRole("combobox", { name: "Reading status", exact: true }), "read");
    await expect(page.getByRole("heading", { name: "No matching chapters in the loaded pages" })).toBeVisible();
    await page.getByRole("button", { name: "Load older chapters", exact: true }).click();
    await expect(group("Older")).toContainText("Older finished title");
  });
});
test("category order has keyboard accessible controls and confirmed backend positions", async ({ page }) => {
  const data = await fixture(page); await page.goto("/library"); await page.getByRole("button", { name: "Library actions", exact: true }).click(); await page.getByRole("button", { name: "Manage collections", exact: true }).click();
  const manager = page.getByRole("dialog", { name: "Manage Categories" }); await expect(manager.getByRole("button", { name: "Move Reading up", exact: true })).toBeDisabled();
  await manager.getByRole("button", { name: "Move Favorites up", exact: true }).click(); await expect.poll(() => data.moves).toEqual([{ id: 2, position: 1 }]); await expect(manager.getByRole("button", { name: "Move Favorites up", exact: true })).toBeDisabled();
  await expect(manager.getByRole("button", { name: "Delete category Default", exact: true })).toHaveCount(0);
});
test("a rejected category reorder leaves the saved order intact", async ({ page }) => {
  await fixture(page, { rejectOrder: true }); await page.goto("/library"); await page.getByRole("button", { name: "Library actions", exact: true }).click(); await page.getByRole("button", { name: "Manage collections", exact: true }).click(); await page.getByRole("button", { name: "Move Favorites up", exact: true }).click(); await expect(page.getByRole("alert")).toContainText("order wasn’t confirmed"); await expect(page.getByRole("button", { name: "Move Reading up", exact: true })).toBeDisabled();
});
for (const light of [false, true]) test(`insights remain accessible in ${light ? "light" : "dark"} mode`, async ({ page }) => {
  await fixture(page, { light }); await page.goto("/upcoming"); await expect(page.getByText(/1 of 1 eligible books checked/)).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const settingsLink = page.getByRole("link", { name: "Settings", exact: true });
  await settingsLink.click();
  const settingsWindow = page.getByRole("dialog", { name: "Settings", exact: true });
  await settingsWindow.getByRole("combobox", { name: "Search settings" }).fill("reading time");
  await settingsWindow.getByRole("option", { name: "Statistics", exact: true }).click();
  await expect(settingsWindow.getByRole("heading", { name: "Statistics", exact: true })).toBeVisible();
  await expect(settingsWindow.getByText("Books in your library", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settingsLink).toBeFocused();
  await expect(page).toHaveURL(/\/upcoming$/);

  await page.setViewportSize({ width: 430, height: 932 });
  expect(await page.locator("body").evaluate((element) => element.scrollWidth <= window.innerWidth)).toBe(true);
  const navigation = page.getByRole("navigation", { name: "Mobile navigation", exact: true });
  await expect(navigation.getByRole("link")).toHaveCount(4);
  await navigation.getByRole("button", { name: "More", exact: true }).click();
  const more = page.getByRole("dialog", { name: "More destinations", exact: true });
  expect((await new AxeBuilder({ page }).include("#compact-destinations").analyze()).violations).toEqual([]);
  await more.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Statistics", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Statistics", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Active reading time", exact: true })).toBeVisible();
  await expect(page.getByText("Books in your library", { exact: true })).toBeVisible();
  expect(await page.locator("body").evaluate((element) => element.scrollWidth <= window.innerWidth)).toBe(true);
  expect((await new AxeBuilder({ page }).include('[aria-label="Mobile navigation"]').analyze()).violations).toEqual([]);
});

test("week navigation, day selection and Today preserve the calendar on Back",async({page})=>{
  await fixture(page);
  await page.goto("/upcoming");
  await page.getByRole("button",{name:"Week view",exact:true}).click();
  const dates=page.getByRole("group",{name:"Calendar dates"});
  await expect(dates.getByRole("button")).toHaveCount(7);
  await page.getByRole("button",{name:"Next week"}).click();
  await dates.getByRole("button",{name:/Thursday, October 15, 2026, Estimated releases · 1/}).click();
  await page.getByRole("link",{name:/Weekly Lantern Estimated/}).click();
  await page.goBack();
  await expect(dates.getByRole("button")).toHaveCount(7);
  await expect(dates.getByRole("button",{name:/Thursday, October 15/})).toHaveAttribute("aria-pressed","true");
  await page.getByRole("button",{name:"Today",exact:true}).click();
  await expect(dates.getByRole("button",{name:/Saturday, October 10/})).toHaveAttribute("aria-current","date");
});

test("Statistics uses distinct denominators for chapter progress, book progress and genres", async ({ page }) => {
  await fixture(page, { light: true });
  await page.goto("/settings/statistics");
  const window = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect(window.getByRole("img", { name: "67% of chapters read" })).toBeVisible();
  const bins = window.getByRole("region", { name: "Books by progress" });
  await expect(bins.locator("dd")).toHaveText(["0", "0", "1", "0", "1"]);
  const genres = window.getByRole("region", { name: "Top genres" });
  await expect(genres.locator("dt")).toHaveText("Fantasy");
  await expect(genres.locator("dd")).toHaveText("2");
  await expect(window.getByText("How these counts work")).toBeVisible();
  await window.getByText("How these counts work").press("Enter");
  await expect(window.getByText(/Device and server copies may overlap/)).toBeVisible();
  const lastBar = bins.locator("dd i").last();
  await expect(lastBar).toHaveCSS("transition-property", "height");
  await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" });
  // The global motion override keeps a 0.01 ms duration for transition events.
  await expect.poll(() => lastBar.evaluate(bar => parseFloat(getComputedStyle(bar).transitionDuration) * 1000)).toBeLessThan(1);
  await expect(bins.locator("dd").last()).toHaveText("1");
  await expect(window.getByRole("img", { name: "67% of chapters read" })).toBeVisible();
});

test("an empty library has no invented completion score or genre", async ({ page }) => {
  await fixture(page);
  await page.route("**/api/graphql", route => {
    if (!route.request().postData()?.includes("GetLibrary")) return route.fallback();
    return route.fulfill({ json: { data: { mangas: { nodes: [], totalCount: 0, pageInfo: { hasNextPage: false, endCursor: null } } } } });
  });
  await page.goto("/statistics");
  await expect(page.getByRole("img", { name: "No chapters available" })).toBeVisible();
  await expect(page.getByText("No chapters to compare yet.")).toBeVisible();
  await expect(page.locator(".reading-ring")).not.toContainText("%");
  await expect(page.locator(".reading-genres")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Refresh library insights" })).toBeEnabled();
});

for (const desktop of [false, true]) {
  test("localized calendar and statistics follow the app language · " + (desktop ? "desktop" : "web"), async ({ page }, info) => {
    if (desktop) await desktopPreview(page, 1024, 768, "dark", "de");
    else await page.setViewportSize({ width: 1280, height: 800 });
    const data = await fixture(page, { language: "de", light: !desktop });
    await page.goto("/upcoming");
    const calendar = page.getByRole("group", { name: "Kalendertage" });
    const day = calendar.getByRole("button", { name: /Donnerstag, 15. Oktober 2026, Erwartete Veröffentlichungen · 1/ });
    await expect(day).toBeVisible();
    await day.press("Enter");
    await expect(page.getByRole("link", { name: /Weekly Lantern Voraussichtlich/ })).toContainText("7 Tage");
    await expect(day).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({ path: info.outputPath("calendar.png") });
    await day.press("PageDown");
    await expect(calendar.getByRole("button", { name: /15. November/ })).toBeFocused();
    await page.keyboard.press("PageUp");
    await expect(day).toBeFocused();
    await page.locator(".room-calendar").evaluate(node => node.dir = "rtl");
    await day.press("ArrowLeft");
    await expect(calendar.getByRole("button", { name: /16. Oktober/ })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(day).toBeFocused();
    expect(data.samples).toEqual([10001]);
    await page.locator('a[href="/statistics"]').last().click();
    await expect(page.getByRole("heading", { name: "Lesefortschritt", exact: true })).toBeVisible();
    await expect(page.locator(".reading-ring")).toHaveAccessibleName(/67\s*% der Kapitel gelesen/);
    await expect(page.locator(".reading-counts")).toHaveCount(2);
    await page.screenshot({ path: info.outputPath("stats.png") });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  });
}

for (const moveFocus of [false, true]) {
  test("a failed calendar sample is not counted and Retry respects focus · move " + moveFocus, async ({ page }) => {
    const data = await fixture(page);
    let requests = 0;
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/graphql", async route => {
      if (route.request().postDataJSON().operationName !== "GetReleaseSample") return route.fallback();
      if (++requests === 1) return route.fulfill({ json: { errors: [{ message: "Temporary failure" }] } });
      await held;
      await route.fallback();
    });
    await page.goto("/upcoming");
    const status = page.locator('.release-list [role="status"]');
    await expect(status).toContainText("0 of 1 eligible books checked");
    await expect(status).toContainText("Couldn’t check · 1");
    const day = page.getByRole("button", { name: /Thursday, October 15/ });
    await day.press("Enter");
    const retry = page.locator(".release-list").getByRole("button", { name: "Retry" });
    await retry.press("Enter");
    await expect(retry).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Enter");
    if (moveFocus) await day.focus();
    release();
    await expect(status).toContainText("1 of 1 eligible books checked");
    await expect(moveFocus ? day : status).toBeFocused();
    await expect(day).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("link", { name: /Weekly Lantern Estimated/ })).toBeVisible();
    expect(requests).toBe(2);
    expect(data.samples).toEqual([10001]);
  });
}

for (const language of Object.keys(translations)) {
  test("tablet calendar and statistics fit in " + language, async ({ page }, info) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    const copy = (await import("../../src/locales/insights/insights-" + language)).default;
    await fixture(page, { language, light: true });
    await page.goto("/upcoming");
    const days = page.getByRole("group", { name: copy.dates });
    const date = new Intl.DateTimeFormat(language, { dateStyle: "full", timeZone: "UTC" }).format(Date.UTC(2026, 9, 15));
    const daily = days.getByRole("button", { name: date + ", " + copy.day.replace("{count}", "1"), exact: true });
    await daily.press("Enter");
    await expect(page.locator(".release-list [role=status]")).toHaveText(copy.checked.replace("{count}", "1").replace("{total}", "1"));
    await expect(page.locator(".release-list strong")).toHaveText(date);
    const assertFit = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
      expect(await page.locator(".yomi-calendar-weekday, .reading-stats h2, .reading-balance dt, .reading-columns dt, .release-list p").evaluateAll(
        nodes => nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.textContent)
      )).toEqual([]);
    };
    await assertFit();
    await page.getByRole("button", { name: copy.week, exact: true }).click();
    await expect(days.getByRole("button")).toHaveCount(7);
    await expect(page.getByRole("button", { name: copy.month, exact: true })).toBeVisible();
    await assertFit();
    await page.locator('.room-insights a[href="/statistics"]').click();
    await expect(page.getByRole("heading", { name: copy.progress, exact: true })).toBeVisible();
    await page.getByText(copy.how, { exact: true }).press("Enter");
    await expect(page.getByText(copy.explain, { exact: true })).toBeVisible();
    await assertFit();
    if (["ru", "ja"].includes(language)) await page.screenshot({ path: info.outputPath("counts-" + language + ".png") });
  });
}

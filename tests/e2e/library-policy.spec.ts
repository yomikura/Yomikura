import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";
const first = "http://127.0.0.1:45677", second = "http://127.0.0.1:45678";
test.use({ serviceWorkers: "block" });
async function fixture(page: Page, options: { language?: string; reject?: boolean; running?: boolean; delayedPolicy?: boolean; schedule?: boolean } = {}) {
  const libraries = new Map([first, second].map((url, index) => [url, { settings: { globalUpdateInterval: index ? 24 : 12, excludeUnreadChapters: false, excludeNotStarted: false, excludeCompleted: false, updateMangas: false }, categories: { nodes: [{ id: 0, name: "Default", order: 0, default: false, includeInUpdate: "UNSET", includeInDownload: "UNSET" }, { id: 1, name: "Reading", order: 1, default: false, includeInUpdate: "UNSET", includeInDownload: "UNSET" }] }, running: !!options.running, startedAt: 0 }]));
  const writes: { url: string; operation: string; patch: any }[] = []; let release!: () => void, waiting = false;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  async function attach(client: Page) {
  await client.addInitScript(({ first, second, schedule, language }) => { if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { language, serverBaseUrl: first, mockMode: false, connectionStatus: "connected", libraryUpdateIntervalHours: schedule ? 6 : 0, activeProfileId: "first", profiles: [{ id: "first", name: "First library", url: first }, { id: "second", name: "Second library", url: second }] } })); }, { first, second, schedule: options.schedule, language:options.language ?? "en" });
  await client.route("**/api/graphql", async (route) => {
    const url = new URL(route.request().url()).origin, library = libraries.get(url); if (!library) return route.abort("connectionrefused");
    const { query, operationName, variables = {} } = route.request().postDataJSON(), name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1]; let data: unknown;
    const jobsInfo = () => ({ isRunning: library.running, finishedJobs: library.running ? 1 : 3, totalJobs: 3, skippedMangasCount: 2 });
    if (name === "GetLibraryPolicy") data = library;
    else if (name === "GetCategories") data = { categories: library.categories };
    else if (name === "SetLibraryPolicy") {
      writes.push({ url, operation: name, patch: variables.input.settings }); if (url === first && options.delayedPolicy) { waiting = true; await pending; }
      if (!options.reject) Object.assign(library.settings, variables.input.settings); data = { setSettings: { settings: library.settings } };
    } else if (name === "SetCollectionPolicy") { const item = library.categories.nodes.find((item) => item.id === variables.input.id)!; writes.push({ url, operation: name, patch: variables.input }); if (!options.reject) Object.assign(item, variables.input.patch); data = { updateCategory: { category: item } }; }
    else if (name === "GetLibraryUpdateStatus") data = { lastUpdateTimestamp: { timestamp: String(library.startedAt) }, libraryUpdateStatus: { jobsInfo: jobsInfo() } };
    else if (name === "UpdateLibrary") { writes.push({ url, operation: name, patch: variables.input }); library.running = true; library.startedAt = Date.now(); data = { updateLibrary: { updateStatus: { jobsInfo: jobsInfo() } } }; }
    else if (name === "StopLibraryUpdate") { writes.push({ url, operation: name, patch: variables.input }); if (!options.reject) library.running = false; data = { updateStop: { clientMutationId: options.reject ? "unconfirmed" : variables.input.clientMutationId } }; }
    else { const method = (mockSdk as unknown as Record<string, (value: unknown) => Promise<unknown>>)[name]; data = method ? await method(variables) : { __typename: "Query" }; }
    await route.fulfill({ json: { data } });
  });
  }
  await attach(page);
  return { libraries, writes, release, waiting: () => waiting, attach };
}
test("library policies and collection defaults are confirmed independently", async ({ page }) => {
  const data = await fixture(page); await page.goto("/settings/library");
  await page.getByRole("checkbox", { name: "Skip books with unread chapters", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Skip books with unread chapters", exact: true })).toBeChecked();
  await expect.poll(() => data.libraries.get(first)!.settings.excludeUnreadChapters).toBe(true);
  await page.getByRole("checkbox", { name: "Refresh book information during updates", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Refresh book information during updates", exact: true })).toBeChecked();
  await expect.poll(() => data.libraries.get(first)!.settings.updateMangas).toBe(true);
  await page.getByRole("checkbox", { name: "Add new books to Reading by default", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Add new books to Reading by default", exact: true })).toBeChecked();
  await expect.poll(() => data.libraries.get(first)!.categories.nodes[1].default).toBe(true);
  await page.getByRole("combobox", { name: "Automatic updates for Reading", exact: true }).click(); await page.getByRole("option", { name: "Exclude", exact: true }).click();
  await expect.poll(() => data.libraries.get(first)!.categories.nodes[1].includeInUpdate).toBe("EXCLUDE");
});
test("an HTTP-success policy mismatch keeps the prior preference and offers recovery", async ({ page }) => {
  await fixture(page, { reject: true }); await page.goto("/settings/library"); await page.getByRole("checkbox", { name: "Skip completed publications", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "couldn’t confirm this change" })).toBeVisible(); await expect(page.getByRole("checkbox", { name: "Skip completed publications", exact: true })).not.toBeChecked();
});
test("update progress remains available after navigation and cancellation waits for confirmation", async ({ page }) => {
  const data = await fixture(page, { running: true }); await page.goto("/settings/library");
  const notice = page.getByRole("complementary", { name: "Library update activity", exact: true }); await expect(notice.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  const settings = page.getByRole("dialog", {name:"Settings", exact:true});
  await expect(settings.getByRole("complementary", {name:"Library update activity"})).toBeVisible();
  await settings.getByRole("button", { name: "Appearance", exact: true }).click();
  await expect(notice).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
  await expect(notice.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  await page.getByRole("link", {name:"Settings", exact:true}).click();
  await expect(page.locator('[aria-label="Library update activity"]')).toHaveCount(1);
  await settings.getByRole("button", { name: "Stop updates", exact: true }).click();
  await expect(notice).toHaveCount(0); expect(data.writes.some((write) => write.operation === "StopLibraryUpdate")).toBe(true);
});
test("an unconfirmed cancellation retains the progress display", async ({ page }) => {
  await fixture(page, { running: true, reject: true }); await page.goto("/settings/library"); const notice = page.getByRole("complementary", { name: "Library update activity", exact: true });
  await notice.getByRole("button", { name: "Stop updates", exact: true }).click(); await expect(notice.getByRole("alert")).toContainText("wasn’t confirmed"); await expect(notice).toBeVisible();
});
test("a delayed first-library setting response cannot replace another profile's values", async ({ page }) => {
  const data = await fixture(page, { delayedPolicy: true }); await page.goto("/settings/library"); await page.getByRole("checkbox", { name: "Skip completed publications", exact: true }).click(); await expect.poll(data.waiting).toBe(true);
  await page.getByRole("combobox", { name: "Server profile", exact: true }).click(); await page.getByRole("option", { name: "Second library", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Library automatic checks", exact: true })).toContainText("Every 24 hours"); data.release();
  await expect(page.getByRole("checkbox", { name: "Skip completed publications", exact: true })).not.toBeChecked();
});
test("returning clients keep the shared schedule and observe one check", async ({ page, browser }) => {
  const data = await fixture(page, { schedule: true });
  const other = await browser.newContext({ timezoneId: "America/Los_Angeles" });
  try {
    const secondPage = await other.newPage();
    await data.attach(secondPage);
    for (const client of [page, secondPage]) {
      await client.clock.install();
      await client.goto("/settings/library");
      await expect(client.getByRole("combobox", { name: "Library automatic checks" })).toContainText("Every 12 hours");
      await expect(client.getByText(/earlier versions requested an extra check.*6 hours/i)).toBeVisible();
      await client.clock.fastForward(13 * 60 * 60 * 1000);
      await client.reload();
      await expect(client.getByRole("button", { name: "Check for updates", exact: true })).toBeEnabled();
    }
    expect(data.writes).toHaveLength(0);
    await page.getByRole("button", { name: "Check for updates", exact: true }).click();
    await expect.poll(() => data.writes.length).toBe(1);
    // The second view can still display its idle snapshot until it polls again.
    await secondPage.getByRole("button", { name: "Check for updates", exact: true }).click();
    await expect(secondPage.getByRole("complementary", { name: "Library update activity" })).toBeVisible();
    expect(data.writes.map(({ operation }) => operation)).toEqual(["UpdateLibrary"]);
    const library = data.libraries.get(first)!;
    library.running = false;
    for (const client of [page, secondPage]) {
      await client.clock.fastForward(31_000);
      await expect(client.getByRole("complementary", { name: "Library update activity" })).toHaveCount(0);
      await expect(client.getByText(/Last check started/).locator("time")).toHaveAttribute("datetime", new Date(library.startedAt).toISOString());
    }
    await page.getByRole("combobox", { name: "Library automatic checks" }).click();
    await page.getByRole("option", { name: "Every 6 hours", exact: true }).click();
    await expect.poll(() => library.settings.globalUpdateInterval).toBe(6);
    await secondPage.reload();
    await expect(secondPage.getByRole("combobox", { name: "Library automatic checks" })).toContainText("Every 6 hours");
  } finally { await other.close(); }
});

// Exercise touchstart/move/end on the rendered surface, not component internals.
async function pull(page: Page, distance = 140, horizontal = 0, endY = distance, endX = horizontal) {
  await page.locator("#main-content").evaluate((element, [dy, dx, lastY, lastX]) => {
    const fire = (type: string, x: number, y: number) => {
      const touch = new Touch({ identifier: 7, target: element, clientX: x, clientY: y });
      element.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === "touchend" ? [] : [touch], changedTouches: [touch] }));
    };
    fire("touchstart", 100, 160);
    fire("touchmove", 100 + dx, 160 + dy);
    fire("touchend", 100 + lastX, 160 + lastY);
  }, [distance, horizontal, endY, endX]);
}

test("collection pulls stay scoped and wheel overscroll requires confirmation", async ({ page }) => {
  const data = await fixture(page);
  await page.goto("/library");
  await page.getByRole("group", {name:"Library views"}).getByRole("button", {name:"Default", exact:true}).click();
  await expect(page.getByRole("button", { name: "Check collection · Default" })).toBeVisible();
  await pull(page, 35);
  await pull(page, 140, 190);
  await pull(page, 140, 0, 40);
  await pull(page, 140, 0, 140, 210);
  await page.locator("#main-content").dispatchEvent("wheel", { deltaY: -220, deltaMode: 0 });
  await expect(page.locator(".pull-refresh")).toHaveAttribute("data-offer", "true");
  expect(data.writes).toEqual([]);
  await pull(page);
  await expect.poll(() => data.writes).toEqual([{url:first, operation:"UpdateLibrary", patch:{categories:[0]}}]);
  await expect(page.getByRole("complementary", {name:"Library update activity"})).toBeVisible();
  await pull(page);
  await expect(page.getByText("A library check is already running.")).toBeVisible();
  expect(data.writes).toHaveLength(1);
});

test("a renamed collection cannot launch a stale or global update", async ({ page }) => {
  const data = await fixture(page);
  await page.goto("/library");
  const strip = page.getByRole("group", {name:"Library views"});
  await strip.getByRole("button", {name:"Reading · Collection", exact:true}).click();
  data.libraries.get(first)!.categories.nodes[1].name = "Changed";
  await page.getByRole("button", { name: "Check collection · Reading" }).click();
  await expect(page.getByText(/Couldn’t confirm the refresh/)).toBeVisible();
  expect(data.writes).toEqual([]);
});

test("smart shelf prompts, cancel never writes, and Updates pulls check the library", async ({ page }) => {
  const data = await fixture(page);
  await page.goto("/library");
  await page.getByRole("button", {name:"Plan to Read",exact:true}).click();
  await pull(page);
  await expect(page.getByText("Check the whole library?")).toBeVisible();
  await page.getByRole("button", { name: "Cancel",exact:true }).click();
  expect(data.writes).toEqual([]);
  await page.goto("/updates");
  await expect(page.getByRole("button", {name:"Check for updates",exact:true})).toBeEnabled();
  await pull(page);
  await expect.poll(() => data.writes).toEqual([{url:first,operation:"UpdateLibrary",patch:{}}]);
});

test("refresh gestures can be turned off without disabling the update button",async ({ page })=>{
  const data = await fixture(page);
  await page.goto("/library");
  await page.getByRole("button", { name: "Library actions", exact:true }).click();
  await page.getByRole("checkbox", { name:"Pull to refresh" }).uncheck();
  await page.goto("/updates");
  const check = page.getByRole("button",{name:"Check for updates",exact:true});
  await expect(check).toBeEnabled();
  await pull(page);
  await expect(page.locator(".pull-refresh")).toBeHidden();
  await check.click();
  await expect.poll(()=>data.writes.length).toBe(1);
});

test("a named collection sends only its own ID, including after a cancelled pull", async ({page}) => {
  const data = await fixture(page);
  await page.goto("/library");
  await page.getByRole("group", {name:"Library views"}).getByRole("button", {name:"Reading · Collection",exact:true}).click();
  await expect(page.getByRole("button",{name:"Check collection · Reading"})).toBeVisible();
  await pull(page, 45);
  await pull(page);
  await expect.poll(()=>data.writes.map(w=>w.patch)).toEqual([{categories:[1]}]);
});

test("history and single-source refresh do not start library jobs", async ({page}) => {
  const data = await fixture(page);
  await page.goto("/history");
  await expect(page.getByRole("button",{name:"Refresh history"})).toBeVisible();
  await pull(page);
  await expect(page.getByText("History refreshed.")).toBeVisible();
  await page.goto("/browse/1");
  await expect(page.locator(".catalog-book").first()).toBeVisible();
  await pull(page);
  await expect(page.getByText("Catalog refreshed.")).toBeVisible();
  expect(data.writes).toEqual([]);
});

test("browser wheel offers one compact action and dismisses it after confirmation", async ({page}) => {
  const data = await fixture(page);
  await page.goto("/updates");
  await expect(page.getByRole("button", {name:"Check for updates", exact:true})).toBeEnabled();
  await page.locator("#main-content").dispatchEvent("wheel", { deltaY:-220, deltaMode:0 });
  const bubble = page.locator(".pull-refresh");
  await expect(bubble).toBeVisible();
  expect(data.writes).toEqual([]);
  await bubble.click();
  await expect.poll(() => data.writes.map(w => w.patch)).toEqual([{}]);
  await expect(bubble).toBeHidden();
});

test("desktop smooth pulls refresh on release without a click, unlike wheel ticks or a reversal", async ({page}) => {
  const data = await fixture(page);
  await page.goto("/library");
  await page.getByRole("group", {name:"Library views"}).getByRole("button", {name:"Default", exact:true}).click();
  await page.evaluate(() => Object.defineProperty(window, "isTauri", {value:true, configurable:true}));
  // Model one physical gesture in one browser task. With a Playwright
  // round trip per sample, a busy runner can exceed the 180ms release gap.
  const burst = (samples: number[]) => page.locator("#main-content").evaluate((node, deltas) => {
    for (const deltaY of deltas) node.dispatchEvent(new WheelEvent("wheel",{deltaY,deltaMode:0,bubbles:true}));
  },samples);
  await burst([-100,-100,-100,-100]);
  await page.waitForTimeout(260);
  await burst([-10,-32,-44,-62,20]);
  await page.waitForTimeout(260);
  expect(data.writes).toEqual([]);
  // Two shorter gestures must not add up to one pull.
  await burst([-10,-32]);
  await expect(page.locator(".pull-refresh")).not.toHaveAttribute("data-pulling","");
  await burst([-44,-62]);
  await expect(page.locator(".pull-refresh")).not.toHaveAttribute("data-pulling","");
  expect(data.writes).toEqual([]);
  await burst([-10,-32,-44,-62]);
  const bubble = page.locator(".pull-refresh");
  await expect(bubble).toHaveCSS("width","36px");
  await expect(bubble).toHaveCSS("height","36px");
  await expect(bubble).toHaveText("");
  await expect.poll(()=>data.writes.map(w=>w.patch)).toEqual([{categories:[0]}]);
});

for (const language of ["en","es","fr","de","ja","pt","zh","ru","it","ko"]) {
  test("library defaults and collection results follow the chosen language · " + language, async ({page}, info) => {
    const copy: typeof import("../../src/locales/policy/policy-en").default = (await import("../../src/locales/policy/policy-"+language)).default;
    const labels: typeof import("../../src/locales/preferences/preferences-en").default = (await import("../../src/locales/preferences/preferences-"+language)).default;
    await page.setViewportSize({ width:1024, height:768 });
    const data=await fixture(page, { language, schedule:true });
    await page.goto("/settings/library");
    const interval=page.getByRole("combobox",{name:labels.policyInterval,exact:true});
    await expect(interval).toContainText(copy.interval.replace("{hours}", "12"));
    const toggle=page.getByRole("checkbox",{name:copy.completed,exact:true});
    await expect(toggle).toHaveAccessibleDescription(copy.completedHint);
    await expect(page.locator("#library-duplicates")).toHaveAccessibleDescription(copy.duplicatesHint);
    if (["ru","de","ja"].includes(language)) await page.screenshot({path:info.outputPath("library-"+language+".png")});
    await toggle.press("Space");
    await expect(toggle).toBeChecked();
    const main=page.getByRole("region",{name:copy.title,exact:true});
    await expect(main.getByRole("status").filter({hasText:copy.saved})).toBeVisible();
    const group=page.getByRole("group",{name:"Reading",exact:true});
    const update=group.getByRole("combobox",{name:copy.named.replace("{action}",copy.updates).replace("{name}","Reading"),exact:true});
    await update.press("Enter");
    await page.getByRole("option",{name:copy.exclude,exact:true}).click();
    await expect(group.getByRole("status")).toHaveText(copy.collectionSaved);
    await expect(main.getByRole("status").filter({hasText:copy.saved})).toBeVisible();
    expect(data.writes.map(r=>r.operation)).toEqual(["SetLibraryPolicy","SetCollectionPolicy"]);
    expect(data.libraries.get(first)!.categories.nodes[1].includeInUpdate).toBe("EXCLUDE");
    expect(await group.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    if (["ru","de","ja"].includes(language)) await page.screenshot({path:info.outputPath("collections-"+language+".png")});
  });
}

for (const move of [false,true]) test("library settings retry respects keyboard intent · move=" + move, async ({page})=>{
  await fixture(page);
  let count=0;
  let release!:()=>void;
  const gate = new Promise<void>(resolve=>release=resolve);
  await page.route("**/api/graphql",async route=>{
    if (route.request().postDataJSON().operationName !== "GetLibraryPolicy") return route.fallback();
    if (++count===1) return route.fulfill({json:{data:null, errors:[{message:"fixture error"}]}});
    await gate;
    return route.fallback();
  });
  try {
    await page.goto("/settings/library");
    const retry=page.getByRole("button",{name:"Retry library preferences"});
    await retry.press("Enter");
    await expect(retry).toHaveAttribute("aria-disabled","true");
    await expect(retry).toBeFocused();
    await retry.press("Enter");
    const other=page.locator("#library-duplicates");
    if(move) await other.focus();
    release();
    const interval=page.locator("#library-automatic-checks");
    await expect(interval).toBeVisible();
    await expect(move?other:interval).toBeFocused();
    expect(count).toBe(2);
  }finally{ release(); }
});

test("a rejected collection change stays with that collection", async ({page})=>{
  await fixture(page,{reject:true});
  await page.goto("/settings/library");
  const group=page.getByRole("group",{name:"Reading",exact:true});
  const add=group.getByRole("checkbox");
  await add.click();
  await expect(group.getByRole("status")).toContainText("couldn’t confirm");
  await expect(add).not.toBeChecked();
  await expect(page.getByRole("region",{name:"Library updates",exact:true})).not.toContainText("couldn’t confirm");
});


test("a collection rule can save while a library change is still pending", async ({page})=>{
  const data=await fixture(page,{delayedPolicy:true});
  try {
    await page.goto("/settings/library");
    const main=page.getByRole("region",{name:"Library updates",exact:true});
    const collection=page.getByRole("group",{name:"Reading",exact:true});
    await main.getByRole("checkbox",{name:"Skip completed publications"}).click();
    await expect.poll(data.waiting).toBe(true);
    await collection.getByRole("checkbox").click();
    await expect(collection.getByRole("status")).toHaveText("Collection preferences saved.");
    await expect(main.getByText("Saving library preferences…")).toBeVisible();
    data.release();
    await expect(main.getByText("Library update preferences saved.")).toBeVisible();
    await expect(collection.getByRole("status")).toHaveText("Collection preferences saved.");
    await expect(collection.getByRole("checkbox")).toBeChecked();
    expect(data.writes.map(r=>r.operation)).toEqual(["SetLibraryPolicy","SetCollectionPolicy"]);
  } finally { data.release(); }
});

for (const language of ["de","ja","ru"]) test("search can open collection rules before Library settings have loaded · "+language, async ({page})=>{
  const labels=(await import("../../src/locales/preferences/preferences-"+language)).default;
  await fixture(page,{language});
  const assets:string[]=[];
  page.on("request",r=>{if (/\/(LibrarySettingsPanel-|policy-\w\w-).*\.js/.test(r.url())) assets.push(r.url())});
  await page.goto("/settings/appearance");
  const search=page.locator('input[role="combobox"]');
  await search.fill(labels.collectionRules);
  const match=page.getByRole("option").filter({hasText:labels.collectionRules});
  await expect(match).toBeVisible();
  expect(assets).toEqual([]);
  await match.click();
  await expect(page.locator("#collection-rules-title")).toBeFocused();
  await expect(page.locator("#collection-rules-title")).toHaveText(labels.collectionRules);
  await expect.poll(()=>assets.filter(url=>url.includes("/policy-"+language+"-")).length).toBe(1);
});

for (const [language,activity,toggle,stop] of [
  ["en","Library update activity","New chapter notices","Stop updates"],
  ["de","Bibliotheksaktualisierung","Hinweise zu neuen Kapiteln","Aktualisierung stoppen"],
  ["es","Actualización de biblioteca","Avisos de capítulos nuevos","Detener actualizaciones"],
  ["fr","Mise à jour de la bibliothèque","Avis de nouveaux chapitres","Arrêter les mises à jour"],
  ["it","Aggiornamento libreria","Avvisi di nuovi capitoli","Ferma aggiornamenti"],
  ["ja","ライブラリの更新","新しい話を通知","更新を停止"],
  ["ko","서재 업데이트","새 회차 알림","업데이트 중지"],
  ["pt","Atualização da biblioteca","Avisos de novos capítulos","Parar atualizações"],
  ["ru","Обновление библиотеки","Новые главы","Остановить обновления"],
  ["zh","书库更新","新章节提醒","停止更新"],
])test("localized chapter notices and a delayed stop preserve keyboard focus · "+language,async({page},info)=>{
  await page.setViewportSize({width:1024,height:768});
  const state=await fixture(page,{language,running:true,reject:true});
  let release!:()=>void,stops=0;
  const pending=new Promise<void>(resolve=>{release=resolve});
  await page.route("**/api/graphql",async route=>{
    if(route.request().postDataJSON()?.operationName==="StopLibraryUpdate"){stops++;await pending}
    await route.fallback();
  });
  await page.goto("/settings/library");
  const region=page.getByRole("complementary",{name:activity,exact:true});
  const check=page.getByRole("checkbox",{name:toggle,exact:true});
  await expect(check).not.toBeChecked();
  await check.press("Space");
  const times=page.locator("section[aria-labelledby=chapter-notice-title] input[type=time]");
  await expect(times).toHaveCount(2);
  for(const input of await times.all())await expect(input).toHaveAccessibleName(/.+/);
  await times.first().fill("23:30");
  await times.last().fill("06:00");
  await expect(region.getByRole("progressbar")).toHaveAttribute("aria-valuenow","1");
  await expect(page.getByRole("button",{name:stop,exact:true})).toHaveCount(1);
  const button=region.getByRole("button",{name:stop,exact:true});
  try{
    await button.press("Enter");
    await expect.poll(()=>stops).toBe(1);
    await page.keyboard.press("Enter");
    await expect(region.locator("button[aria-disabled=true]")).toBeFocused();
  }finally{release()}
  const warning=region.getByRole("alert");
  await expect(warning).toBeVisible();
  if(language!=="en")await expect(warning).not.toContainText("Stopping wasn’t confirmed");
  await expect(button).toBeFocused();
  expect(stops).toBe(1);
  expect(state.writes.filter(w=>w.operation==="StopLibraryUpdate")).toHaveLength(1);
  if(["de","ja","ru"].includes(language))await page.screenshot({path:info.outputPath("stop-"+language+".png")});
  await page.reload();
  await expect(times.first()).toHaveValue("23:30");
  await expect(times.last()).toHaveValue("06:00");
});

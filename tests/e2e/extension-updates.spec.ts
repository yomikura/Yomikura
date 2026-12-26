import { desktopPreview } from "./fixtures/desktopPreview";
import { translations } from "../../src/locales/translations";
import type english from "../../src/locales/extensions/extensions-en";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { installTrackerFixture, trackerFixture } from "./fixtures/tracking";

test.use({ serviceWorkers: "block" });

async function extensionFixture(page: Page) {
  await installTrackerFixture(page, [trackerFixture()]);
  const extensions = [
    { pkgName: "first", name: "First source", isInstalled: true, hasUpdate: true },
    { pkgName: "second", name: "Second source", isInstalled: true, hasUpdate: true },
    { pkgName: "available", name: "Available source", isInstalled: false, hasUpdate: true },
  ].map((extension) => ({ ...extension, lang: "en", isNsfw: false, isObsolete: false, contentWarning: "SAFE", versionName: "2.0", versionCodeLong: "2", iconUrl: "", extensionStore: { name: "Chosen publisher", indexUrl: "https://publisher.example/store.json" } }));
  const state = { extensions, checks: 0, actions: [] as any[], failCheck: false, denySecond: false };
  await page.route("**/api/graphql", async (route) => {
    const { operationName, variables = {} } = route.request().postDataJSON();
    let data: unknown;
    if (operationName === "GetExtensionStores") data = { extensionStores: { totalCount: 1, nodes: [{ name: "Chosen publisher", indexUrl: "https://publisher.example/store.json" }] } };
    else if (operationName === "FetchExtensionCatalog") {
      state.checks += 1;
      if (state.failCheck) return route.fulfill({ json: { errors: [{ message: "Publisher unavailable" }] } });
      data = { fetchExtensions: { extensions: extensions.map(({ pkgName }) => ({ pkgName })) } };
    } else if (operationName === "GetExtensions") data = { extensions: { totalCount: extensions.length, nodes: extensions, pageInfo: { hasNextPage: false, endCursor: null } } };
    else if (operationName === "GetExtensionState") data = { extension: extensions.find((extension) => extension.pkgName === variables.pkgName) };
    else if (operationName === "ToggleExtensionInstall") {
      state.actions.push(variables.input);
      const extension = extensions.find((item) => item.pkgName === variables.input.id)!;
      if (state.denySecond && extension.pkgName === "second") {
        return route.fulfill({json:{errors:[{message:"Exception while fetching data: Unauthorized"}]}});
      }
      if (variables.input.patch.update) Object.assign(extension, { hasUpdate: false, versionCodeLong: "3", versionName: "3.0" });
      data = { updateExtension: { extension } };
    } else return route.fallback();
    await route.fulfill({ json: { data } });
  });
  return state;
}

test("source updates are discovered from the library and install only after an explicit action", async ({ page }) => {
  const state = await extensionFixture(page);
  await page.goto("/library");
  const notice = page.getByRole("status", { name: "Extension updates", exact: true });
  await expect(notice).toContainText("2 source extension updates are available");
  expect(state.checks).toBe(1);
  expect(state.actions).toEqual([]);
  await notice.getByRole("link", { name: "Review updates", exact: true }).click();
  await expect(page.getByRole("button", { name: "Updates (2)", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Available source", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Update all (2)", exact: true }).click();
  await expect(page.getByText("Extension updates checked", { exact: true })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Extension updates checked" })).toContainText("First source · Updated to 3.0");
  expect(state.actions).toEqual([{ id: "first", patch: { update: true } }, { id: "second", patch: { update: true } }]);
  await expect(page.getByRole("button", { name: "Updates (0)", exact: true })).toBeVisible();
  await page.goto("/library");
  await expect(notice).toHaveCount(0);
  expect(state.checks).toBe(1);
});

test("a dismissed source update notice leaves updates reachable and failed checks retain the known list", async ({ page }) => {
  const state = await extensionFixture(page);
  await page.goto("/library");
  await page.getByRole("button", { name: "Dismiss extension update notice", exact: true }).click();
  await expect(page.getByRole("status", { name: "Extension updates", exact: true })).toHaveCount(0);
  await page.goto("/extensions?view=updates");
  await expect(page.getByText("First source", { exact: true })).toBeVisible();
  state.failCheck = true;
  await page.getByRole("button", { name: "Refresh catalog", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Catalog refresh failed");
  await expect(page.getByText("First source", { exact: true })).toBeVisible();
  expect(state.actions).toEqual([]);
  state.failCheck = false;
  await page.getByRole("button", { name: "Refresh catalog", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Catalog refreshed" })).toBeVisible();
});

test("source update controls fit a compact light reading room and remain accessible", async ({ page }) => {
  await extensionFixture(page);
  await page.addInitScript(() => { const settings = JSON.parse(localStorage.getItem("yomikura-settings")!); settings.state.themeMode = "light"; settings.state.colorPalette = "moonstone"; localStorage.setItem("yomikura-settings", JSON.stringify(settings)); });
  await page.setViewportSize({ width: 430, height: 900 });
  await page.goto("/extensions?view=updates");
  await expect(page.getByRole("button", { name: "Updates (2)", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const violations = (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical");
  expect(violations).toEqual([]);
});

test("a denied GraphQL operation retains verified successes and does not try an install", async ({page}) => {
  const state = await extensionFixture(page);
  state.denySecond = true;
  await page.goto("/library");
  await page.getByRole("link", {name:"Review updates"}).click();
  await page.getByRole("button", {name:"Update all (2)"}).click();
  const report = page.getByRole("alert").filter({hasText:"Extension updates need attention"});
  await expect(report).toContainText("1 updated · 0 unchanged · 0 recovered · 1 unverified");
  await expect(report).toContainText("Second source · Sign in");
  expect(state.actions).toEqual([{id:"first",patch:{update:true}},{id:"second",patch:{update:true}}]);
  expect(state.extensions[1].hasUpdate).toBe(true);
});

test("extension checks count processed sources without claiming a failed update succeeded", async ({page},info)=>{
  const state=await extensionFixture(page);
  state.denySecond=true;
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve});
  await page.route("**/api/graphql",async route=>{
    const {operationName,variables}=route.request().postDataJSON();
    if(operationName==="ToggleExtensionInstall" && variables.input.id==="second")await gate;
    await route.fallback();
  });
  try {
    await page.goto("/library");
    await page.getByRole("link",{name:"Review updates"}).click();
    await page.getByRole("button",{name:"Update all (2)"}).click();
    const progress=page.getByRole("progressbar",{name:"Checking extensions"});
    await expect(progress).toHaveAttribute("value","1");
    await expect(progress).toHaveAttribute("max","2");
    await expect(page.getByText("Extension updates checked",{exact:true})).toHaveCount(0);
    await expect(page.locator(".extension-catalog .animate-spin")).toHaveCount(1);
    await expect(page.locator(".extension-catalog [aria-busy=true]")).toContainText("Second source");
    await page.screenshot({path:info.outputPath("08-extensions.png")});
    release();
    await expect(progress).toHaveCount(0);
    await expect(page.getByRole("alert").filter({hasText:"Extension updates need attention"})).toContainText("1 unverified");
    expect(state.actions).toHaveLength(2);
  } finally {release()}
});

for (const width of [1024,1440]) test("extension details and commands stay separate at "+width, async ({page},info)=>{
  await page.setViewportSize({width,height:width===1024?768:900});
  const state=await extensionFixture(page);
  const long="A long extension title · "+ "連載作品".repeat(12);
  Object.assign(state.extensions[0],{name:long,contentWarning:"MIXED",isObsolete:true,versionName:"2026.10.19-preview.3"});
  state.extensions[0].extensionStore.name="Publisher without spaces "+"A".repeat(45);
  await page.goto("/extensions");
  const cards=page.locator(".extension-catalog .yomi-catalog-item");
  await expect(cards).toHaveCount(3);
  await page.evaluate(()=>document.fonts.ready);
  for(const card of await cards.all()){
    const dimensions=await card.evaluate(node=>{
      const copy=node.querySelector(".yomi-catalog-copy")!;
      const actions=node.querySelector(".extension-controls")!;
      const rect=copy.getBoundingClientRect();
      const button=actions.getBoundingClientRect();
      return {gap:button.left-rect.right,overflow:Math.max(...[node,copy,...copy.querySelectorAll("*")].map(el=>el.scrollWidth-el.clientWidth))};
    });
    expect(dimensions.gap).toBeGreaterThanOrEqual(8);
    expect(dimensions.overflow).toBeLessThan(2);
  }
  await expect(page.getByRole("button",{name:"Update "+long,exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("extensions-"+width+".png")});
});

for(const mode of ["no store","empty catalog","failed check"]){
  test("extension guidance requires evidence · "+mode,async({page},info)=>{
    const state=await extensionFixture(page);
    state.extensions.length=0;
    if(mode==="no store")await page.route("**/api/graphql",route=>
      route.request().postDataJSON().operationName==="GetExtensionStores"
        ?route.fulfill({json:{data:{extensionStores:{nodes:[],totalCount:0}}}}):route.fallback());
    state.failCheck=mode==="failed check";
    await page.setViewportSize({width:1024,height:768});
    await page.goto("/extensions");
    if(mode==="failed check")await expect(page.getByRole("status").filter({hasText:"Couldn’t check the catalog"})).toBeVisible();
    await expect(page.getByText("No extensions to show",{exact:true})).toHaveCount(mode==="failed check"?0:1);
    await expect(page.getByText(/add a store you trust/i)).toHaveCount(mode==="no store"?1:0);
    await expect(page.getByText(/Couldn’t check the catalog/)).toHaveCount(mode==="failed check"?1:0);
    await expect(page.getByText(/existing extension list is still available|You need to add/)).toHaveCount(0);
    expect(state.actions).toEqual([]);
    expect(state.checks).toBe(mode==="no store"?0:1);
    await page.screenshot({path:info.outputPath("catalog-"+mode.replace(" ","-")+".png")});
  });
}

for (const language of Object.keys(translations)) for (const desktop of [false, true]) {
  test("extension scope and privacy · " + language + (desktop ? " desktop" : " web"), async ({page}, info) => {
    const copy: typeof english = (await import("../../src/locales/extensions/extensions-" + language)).default;
    if (desktop) await desktopPreview(page, 1024, 768, "dark", language);
    else await page.setViewportSize({width: 1024, height: 768});
    const backend = trackerFixture().backend;
    await page.addInitScript(({language, backend, desktop}) => {
      localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: {
        language, serverBaseUrl: backend, activeProfileId: "first", profiles: [{id:"first", name:"Synthetic", url:backend}],
        connectionStatus:"connected", mockMode:false, showNsfw:false, reducedMotion:true,
        themeMode:desktop ? "dark" : "light", colorPalette:desktop ? "ember" : "forest",
      } }));
    }, {language, backend, desktop});
    const state = await extensionFixture(page);
    state.extensions[1].isNsfw = true;
    await page.goto("/library");
    const review = page.locator('a[href="/extensions?view=updates"]').first();
    await expect(review).toBeVisible();
    if (language !== "en") await expect(review).not.toHaveText("Review updates");
    await expect(page.getByText(/Second source/)).toHaveCount(0);
    await review.click();
    const update = page.getByRole("button", {name:copy.updateAll.replace("{count}", "2"), exact:true});
    const description = (count: number) => copy.scope.replace("{count}", String(count));
    await expect(update).toHaveAccessibleDescription(description(1));
    await expect(page.locator(".extension-catalog .yomi-catalog-item")).toHaveCount(1);
    const search = page.getByRole("textbox", { name: copy.search, exact: true });
    await search.fill("رحلة 海辺");
    await expect(search).toHaveCSS("direction", "rtl");
    await expect(update).toHaveAccessibleDescription(description(2));
    await expect(page.getByText(copy.noMatch, {exact: true})).toBeVisible();
    await page.getByRole("button", {name:copy.clear, exact:true}).press("Enter");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(update).toHaveAccessibleDescription(description(1));
    await expect(page.getByText(/Second source/)).toHaveCount(0);
    await expect(page.getByRole("button", {name:copy.showAdult, exact:true})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    if (["de","ja","ru"].includes(language)) await page.screenshot({path:info.outputPath("scope-" + language + ".png")});
    expect(state.actions).toEqual([]);
    await update.press("Enter");
    await expect(page.getByText(copy.batchDone, {exact:true})).toBeVisible();
    await expect(page.getByText(healthLabels[language].hiddenName, {exact:true})).toBeVisible();
    await expect(page.getByText(/Second source/)).toHaveCount(0);
    expect(state.actions).toEqual([{ id:"first", patch:{ update:true } }, { id:"second", patch:{ update:true } }]);
  });
}

test("hiding a restricted extension while updating also hides its name in the result", async ({page}) => {
  const state = await extensionFixture(page);
  state.extensions[1].isNsfw = true;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let requested = false;
  await page.route("**/api/graphql", async route => {
    if (route.request().postDataJSON().operationName === "ToggleExtensionInstall") {
      requested = true;
      await held;
    }
    return route.fallback();
  });
  try {
    await page.goto("/extensions?view=updates");
    await page.getByRole("button", {name:"Show 18+ extensions"}).click();
    await page.getByRole("button", {name:"Update Second source"}).click();
    await expect.poll(() => requested).toBe(true);
    await page.getByRole("button", {name:"Hide 18+ extensions"}).click();
    await expect(page.getByText(/Second source/)).toHaveCount(0);
    release();
    const result = page.getByRole("status").filter({ hasText:"Extension updated" });
    await expect(result).toContainText("Hidden extension · Updated to 3.0");
    await expect(page.getByText(/Second source/)).toHaveCount(0);
    expect(state.actions).toEqual([{id:"second",patch:{update:true}}]);
  } finally {
    release();
  }
});

const healthLabels: Record<string,{hiddenName:string;obsolete:string}> = {
  "en": {
    "hiddenName": "Hidden extension",
    "obsolete": "No longer listed"
  },
  "de": {
    "hiddenName": "Ausgeblendete Erweiterung",
    "obsolete": "Nicht mehr gelistet"
  },
  "es": {
    "hiddenName": "Extensión oculta",
    "obsolete": "Ya no figura en el catálogo"
  },
  "fr": {
    "hiddenName": "Extension masquée",
    "obsolete": "Retirée du catalogue"
  },
  "it": {
    "hiddenName": "Estensione nascosta",
    "obsolete": "Non più in catalogo"
  },
  "ja": {
    "hiddenName": "非表示の拡張機能",
    "obsolete": "配布終了"
  },
  "ko": {
    "hiddenName": "숨겨진 확장 프로그램",
    "obsolete": "목록에서 제외됨"
  },
  "pt": {
    "hiddenName": "Extensão oculta",
    "obsolete": "Fora do catálogo"
  },
  "ru": {
    "hiddenName": "Скрытое расширение",
    "obsolete": "Больше нет в каталоге"
  },
  "zh": {
    "hiddenName": "已隐藏的扩展",
    "obsolete": "已下架"
  }
};

for (const language of Object.keys(translations)) {
  test("Advanced conceals hidden extension names and shows each package once · "+language, async({page},info)=>{
    await page.setViewportSize({width:1024,height:768});
    const backend=trackerFixture().backend;
    await page.addInitScript(({language,backend})=>{
      localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
        language,serverBaseUrl:backend,activeProfileId:"first",profiles:[{id:"first",name:"Synthetic",url:backend}],
        connectionStatus:"connected",mockMode:false,showNsfw:false,reducedMotion:true,
      }}));
    },{language,backend});
    const state=await extensionFixture(page);
    state.extensions[0].isObsolete=true;
    state.extensions[1].isNsfw=true;
    await page.goto("/settings/advanced");
    const health=page.locator("#advanced-health").locator("..");
    await expect(health.getByText("First source",{exact:true}).first()).toBeVisible();
    await expect(health).not.toContainText("Second source");
    await expect(health.getByText("First source",{exact:true})).toHaveCount(1);
    await expect(health.getByRole("listitem")).toHaveCount(2);
    await expect(health.getByText(healthLabels[language].hiddenName,{exact:true})).toBeVisible();
    const retired=health.getByRole("listitem").filter({hasText:"First source"});
    await expect(retired).toContainText(healthLabels[language].obsolete);
    if(language!=="en")await expect(health.locator("#advanced-health")).not.toHaveText("Extension health");
    if(language!=="en")await expect(health).not.toContainText(/\bObsolete\b|\bobsolete\b|\bupdate\b/);
    await health.scrollIntoViewIfNeeded();
    expect(await health.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    if(["de","ru","ja"].includes(language))await page.screenshot({path:info.outputPath("health-"+language+".png")});
    expect(state.actions).toEqual([]);
  });
}

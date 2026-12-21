import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { desktopPreview } from "./fixtures/desktopPreview";
import { translations } from "../../src/locales/translations";
import { chooseOption } from "./fixtures/themedSelect";

const server = "http://127.0.0.1:45673";
const sourceId = "9007199254740993";
const marker = "33333333-3333-4333-8333-333333333333";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function setup(page: Page, { openCatalog = true } = {}) {
  const books = ["Summer Rain","Moonlit","Moonlit","Starlight","Snow","Cedar"].map((title, i) => ({
    id: i+1, url:"/edition/"+(i+1),title, sourceId, inLibrary: i === 0, categories: i === 0 ? [1] : [] as number[],
  }));
  const sources = [[sourceId,"Blue","en"],["20","Gold","fr"],["21","Green","ja"],["0","Local","localsourcelang"]]
    .map(([id,name,lang])=>({id,name,lang,supportsLatest:id === sourceId,isConfigurable:false,isNsfw:false,extension:{isInstalled:true,pkgName:"test"}}));
  const cats = [{id:1,name:"Weekends",order:1,default:true},{id:2,name:"Fantasy",order:2,default:false}];
  const log = { writes: [] as number[], patches: [] as number[], searches: [] as string[], fail: 0, switchAfter: 0,
    inventoryFail: false, duplicateAfter: false, busy: 0, peak: 0, hold: false, release: () => {} };
  let identity = marker;
  await page.addInitScript(({ server })=>{
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version:0, state:{
      serverBaseUrl:server, mockMode:false, connectionStatus:"connected", activeProfileId:"one", profiles:[{id:"one",name:"First",url:server}],
    }}));
  },{server});
  await page.route("**/api/graphql",async route=>{
    const {operationName:name,variables:v={}}=route.request().postDataJSON();
    const book = books.find(b=>b.id === (v.id ?? v.input?.id));
    const snapshot = (b:typeof books[number])=>({...b,categories:{nodes:b.categories.map(id=>({id}))},thumbnailUrl:null,source:{name:"Blue"}});
    const connection = (nodes:unknown[])=>({nodes,totalCount:nodes.length,pageInfo:{hasNextPage:false,endCursor:null}});
    let data:unknown;
    if (name === "YomikuraLibraryIdentity") data = {metas:{nodes:[{key:"yomikura.library.identity.v1",value:identity}]}};
    else if (name === "GetSources") data = {sources:connection(sources)};
    else if (name === "GetSourceFilters") data={source:{id:v.id, name:"Blue",filters:[]}};
    else if (name === "GetCategories") data={categories:{nodes:cats}};
    else if (name === "GetLibrary") {
      if (log.inventoryFail && log.patches.length) return route.fulfill({json:{errors:[{message:"Interrupted"}]}});
      data={mangas:connection(books.filter(b=>b.inLibrary).map(snapshot))};
    } else if (name === "FetchSourceManga") {
      if (v.input.type === "SEARCH") {
        log.searches.push(v.input.source);
        log.peak=Math.max(log.peak,++log.busy);
        await new Promise(resolve=>setTimeout(resolve,50));
        log.busy--;
      }
      data={fetchSourceManga:{hasNextPage:v.input.page===1,mangas:(v.input.page===1 ? books.slice(0,5) : books.slice(5)).map(snapshot)}};
    } else if (name === "GetMigrationManga" || name === "GetMangaDetails") {
      if (log.hold && name === "GetMigrationManga") await new Promise<void>(resolve=>{log.release=resolve; log.hold=false;});
      data={manga:{...snapshot(book!),initialized:true,chapters:{nodes:[]}}};
    } else if (name === "ToggleMangaLibrary") {
      log.writes.push(book!.id);
      book!.inLibrary = v.input.patch.inLibrary;
      data={updateManga:{manga:snapshot(book!)}};
    } else if (name === "UpdateMangaCategories") {
      log.patches.push(book!.id);
      expect(v.input.patch.removeFromCategories).toEqual([]);
      if(log.fail===book!.id) return route.fulfill({json:{errors:[{message:"Denied"}]}});
      book!.categories=[...new Set<number>([...book!.categories,...v.input.patch.addToCategories])];
      if (log.switchAfter===book!.id) identity="44444444-4444-4444-8444-444444444444";
      if(log.duplicateAfter) books[0].title="Snow";
      data={updateMangaCategories:{manga:{id:book!.id}}};
    } else {
      const method=(mockSdk as unknown as Record<string,(args:unknown)=>Promise<unknown>>)[name];
      data=method ? await method(v) : {__typename:"Query"};
    }
    await route.fulfill({json:{data}});
  });
  if (openCatalog) {
    await page.goto("/browse/"+sourceId);
    await expect(button(page,"Default collection")).toBeVisible();
  }
  return {books,cats,log};
}

test("source defaults apply to single and bulk add, explicit empty and inherit survive reload", async ({page})=>{
  const {log}=await setup(page);
  for (const [value,category] of [["Fantasy","Fantasy"],["No collection",""],["Use library default","Weekends"]]) {
    await button(page,"Default collection").click();
    await page.getByRole("radio",{name:value}).check();
    await button(page,"Save default").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.reload();
    await button(page,"Add Starlight to library").click();
    const dialog=page.getByRole("dialog");
    await expect(dialog.getByRole("checkbox")).toHaveCount(2);
    await expect(dialog.locator("input:checked")).toHaveCount(category ? 1 : 0);
    if(category) await expect(dialog.getByRole("checkbox",{name:new RegExp(category)})).toBeChecked();
    await button(page,"Cancel").click();
    await button(page,"Add books").click();
    await expect(dialog.getByText("Collections for selected books")).toBeVisible();
    await expect(dialog.locator("input:checked")).toHaveCount(category ? 1 : 0);
    await button(page,"Cancel").click();
  }
  expect(log.writes).toEqual([]);
});

test("stale category identity cannot silently select a replacement with the same name", async ({page})=>{
  const {cats,log}=await setup(page);
  await button(page,"Default collection").click();
  await page.getByRole("radio",{name:"Fantasy"}).check();
  await button(page,"Save default").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  cats[1].id=77;
  await button(page,"Add books").click();
  await expect(page.getByText(/saved collection changed/i)).toBeVisible();
  await expect(page.getByRole("dialog").locator("input:checked")).toHaveCount(0);
  await button(page,"Cancel").click();
  expect(log.writes).toEqual([]);
});

test("duplicate approvals are per edition and category failure is never counted as success",async ({page})=>{
  const {log,books}=await setup(page);
  const order = page.getByRole("group", {name:"Catalog order"});
  await expect(order.getByRole("button", {name:"Popular"})).toHaveAttribute("aria-pressed","true");
  await expect(order.getByRole("button", {name:"Latest"})).toBeVisible();
  log.fail=4;
  await button(page,"Add books").click();
  const editions = page.getByRole("dialog").getByRole("checkbox", {name:/^Moonlit/});
  await expect(editions).toHaveCount(2);
  await expect(editions.nth(0)).toHaveAccessibleName("Moonlit (#2)");
  await expect(editions.nth(1)).toHaveAccessibleName("Moonlit (#3)");
  await editions.nth(1).check();
  await expect(editions.nth(0)).not.toBeChecked();
  await expect(editions.nth(1)).toHaveAccessibleName("Moonlit (#3)");
  expect(log.writes).toEqual([]);
  await button(page,"Select all visible").click();
  await expect(page.getByRole("dialog").getByText("Summer Rain")).toHaveCount(0);
  const save=button(page,"Add to library (4)");
  await expect(save).toBeDisabled();
  await page.getByRole("checkbox",{name:"Add edition #2 anyway"}).check();
  await expect(save).toBeDisabled();
  await page.getByRole("checkbox",{name:"Add edition #3 anyway"}).check();
  await page.getByRole("checkbox",{name:"Fantasy"}).check();
  await save.click();
  await expect(page.getByText("3 of 4 added")).toBeVisible();
  await expect(page.getByText("Starlight (#4) · Not confirmed")).toBeVisible();
  expect(log.writes).toEqual([2,3,4,5]);
  expect(books[1].categories).toEqual([1,2]);
  expect(books[0].categories).toEqual([1]);
  await button(page,"Done").click();
  await expect(button(page,"Add Snow to library")).toHaveCount(0);
  // Membership succeeded. The failed collection assignment must remain
  // unconfirmed in the report, while the catalogue shows actual membership.
  await expect(page.locator(".catalog-book").filter({hasText:"Starlight"}).getByText("In Library")).toBeVisible();
  await expect(button(page,"Add Starlight to library")).toHaveCount(0);
});

for(const scenario of ["later duplicate","inventory loss","changed marker","retained memberships","changed title","wrong source"]) {
  test("bulk add handles "+scenario,async ({page})=>{
    const {log,books}=await setup(page);
    await button(page,"Add books").click();
    await page.getByRole("checkbox",{name:"Starlight"}).check();
    await page.getByRole("checkbox",{name:"Snow"}).check();
    if(scenario==="inventory loss") log.inventoryFail=true;
    if(scenario==="later duplicate") log.duplicateAfter=true;
    if(scenario==="changed marker") log.switchAfter=4;
    if(scenario==="retained memberships") books[3].categories=[2];
    if(scenario==="changed title") books[3].title="Replacement";
    if(scenario==="wrong source") books[3].sourceId="20";
    await button(page,"Add to library (2)").click();
    const firstOnly=["inventory loss","later duplicate","changed marker"].includes(scenario);
    await expect(page.getByText(scenario==="changed marker" ? "0 of 2 added" : "1 of 2 added")).toBeVisible();
    expect(log.writes).toEqual(firstOnly?[4]:[5]);
    if(scenario==="inventory loss") await expect(page.getByText(/Snow .*Not attempted/)).toBeVisible();
    if(scenario==="later duplicate") await expect(page.getByText(/Snow .*Review again/)).toBeVisible();
  });
}

test("switching catalogs resets query and pagination, Back restores the exact previous page", async ({page})=>{
  const {log}=await setup(page);
  await page.goto("/browse/"+sourceId+"?query=Rain&page=2");
  await expect(page.getByRole("link",{name:"Cedar"})).toBeVisible();
  await switchSource(page, "20");
  await expect(page).toHaveURL(/browse\/20$/);
  await expect(button(page,"Latest")).toHaveCount(0);
  await expect(page.getByRole("textbox",{name:"Search manga in source"})).toHaveValue("");
  await page.goBack();
  await expect(page.getByRole("link",{name:"Cedar"})).toBeVisible();
  await button(page,"Add books").click();
  await button(page,"Select all visible").click();
  await button(page,"Add to library (1)").click();
  await expect(page.getByText("1 of 1 added")).toBeVisible();
  expect(log.writes).toEqual([6]);
});
async function switchSource(page:Page, value:string) {
  await page.getByRole("combobox",{name:"Switch source"}).click();
  await page.locator('[role="option"][data-value="'+value+'"]').click();
}

test("multiple languages and hidden pins constrain Discover, global requests and the switcher", async ({page})=>{
  const {log}=await setup(page);
  await page.goto("/browse/sources");
  await button(page,"Pin Blue").click();
  await button(page,"Source visibility").click();
  await button(page,"EN").click();
  await button(page,"FR").click();
  await page.getByRole("checkbox",{name:"Blue · EN"}).check();
  await button(page,"Apply").click();
  await page.reload();
  await expect(page.getByRole("link",{name:"Browse Gold"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Browse Local"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Browse Blue"})).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Browse Green"})).toHaveCount(0);
  await page.getByRole("searchbox",{name:"Search titles"}).fill("Night");
  await button(page,"Search").click();
  await expect.poll(()=>log.searches.length).toBe(2);
  expect(log.searches.sort()).toEqual(["0","20"]);
  await page.goto("/browse/"+sourceId);
  await expect(page.getByRole("heading",{name:"Blue",exact:true})).toBeVisible();
  await page.getByRole("combobox",{name:"Switch source"}).click();
  await expect(page.getByRole("option",{name:/Green/})).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.goto("/browse/sources");
  await page.getByRole("button",{name:/Source visibility/}).click();
  await button(page,"Show all").click();
  await button(page,"Apply").click();
  await expect(button(page,"Unpin Blue")).toBeVisible();
});

test("an explicit stop finishes only the in-flight title and reports the rest",async ({page})=>{
  const {log}=await setup(page);
  await button(page,"Add books").click();
  await page.getByRole("checkbox",{name:"Starlight"}).check();
  await page.getByRole("checkbox",{name:"Snow"}).check();
  log.hold=true;
  await button(page,"Add to library (2)").click();
  await expect.poll(()=>log.hold).toBe(false);
  const stop=button(page,"Stop after current book");
  await stop.press("Enter");
  await expect(stop).toBeFocused();
  await expect(stop).toBeDisabled();
  await expect(button(page,"Add to library (2)")).toHaveCount(0);
  await expect(page.getByRole("status").filter({hasText:"Stopping"})).toBeVisible();
  await page.keyboard.press("Enter");
  log.release();
  await expect(page.getByText("1 of 2 added")).toBeVisible();
  await expect(page.getByText(/Snow .*Not attempted/)).toBeVisible();
  expect(log.writes).toEqual([4]);
});

test("search concurrency can be lowered without excluding any providers",async ({page})=>{
  const {log}=await setup(page);
  await page.goto("/settings/browse");
  await chooseOption(page.getByRole("combobox",{name:"Simultaneous source searches"}),"1");
  await page.goto("/browse/search?q=Quiet");
  await expect.poll(()=>log.searches.length).toBe(4);
  expect(log.peak).toBe(1);
});

test("OPDS clipboard denial leaves the feed address available for manual copy",async ({page})=>{
  await setup(page);
  await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:undefined}));
  await page.goto("/settings/advanced");
  await button(page,"Copy URL").click();
  await expect(page.getByText(/Clipboard unavailable/)).toBeVisible();
  const address=page.getByRole("textbox",{name:"OPDS feed",exact:true});
  await expect(address).toBeVisible();
  await expect(address).toHaveValue(server+"/api/opds/v1.2");
});

test("a catalog refresh cannot retain consent for a replacement under the same ID", async ({page}) => {
  const {books,log} = await setup(page);
  await button(page,"Add books").click();
  await page.getByRole("checkbox",{name:"Starlight"}).check();
  books[3].title = "Different book";
  const refreshed = page.waitForResponse(response => response.request().method() === "POST" &&
    response.request().postDataJSON().operationName === "FetchSourceManga");
  await page.evaluate(()=>window.dispatchEvent(new Event("visibilitychange")));
  expect((await (await refreshed).json()).data.fetchSourceManga.mangas[3].title).toBe("Different book");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("link",{name:"Different book"})).toBeVisible();
  expect(log.writes).toEqual([]);
});

test("a new membership during review is never overwritten",async ({page})=>{
  const {books,log}=await setup(page);
  await button(page,"Add books").click();
  await page.getByRole("checkbox",{name:"Starlight"}).check();
  books[3].inLibrary=true;
  books[3].categories=[2];
  await button(page,"Add to library (1)").click();
  await expect(page.getByText(/Starlight .*Already in library/)).toBeVisible();
  expect(log.writes).toEqual([]);
  expect(log.patches).toEqual([]);
});

test("narrow Local catalog and source preferences keep review controls on screen",async ({page},info)=>{
  await page.setViewportSize({width:360,height:740});
  await setup(page);
  await page.goto("/browse/0");
  await expect(page.getByRole("link",{name:"Import options"})).toHaveAttribute("href","/settings/advanced");
  await button(page,"Add books").click();
  await button(page,"Select all visible").click();
  await expect(button(page,"Cancel")).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.screenshot({path:info.outputPath("review.png")});
  await button(page,"Cancel").click();
  await page.goto("/browse/sources");
  await page.getByRole("button",{name:/Source visibility/}).click();
  await expect(button(page,"Apply")).toBeInViewport();
  await page.screenshot({path:info.outputPath("visibility.png")});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("Local loads covers near the viewport and reaches the last entry of a long page",async ({page})=>{
  await page.setViewportSize({width:1280,height:800});
  await setup(page);
  const covers = new Set<string>();
  await page.route(server+"/covers/**",async route=>{
    covers.add(route.request().url().split("/").pop()!);
    await route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="80" height="120" fill="green"/></svg>'});
  });
  await page.route("**/api/graphql",async route=>{
    const {operationName,variables}=route.request().postDataJSON();
    if(operationName!=="FetchSourceManga" || variables.input.source!=="0") return route.fallback();
    const mangas=Array.from({length:250},(_,i)=>({id:500+i,title:"Local book "+i,inLibrary:false,thumbnailUrl:"/covers/"+i}));
    await route.fulfill({json:{data:{fetchSourceManga:{hasNextPage:false,mangas}}}});
  });
  await page.goto("/browse/0");
  const last=page.getByRole("link",{name:"Local book 249",exact:true});
  await expect(last).toHaveCount(1);
  await expect.poll(()=>covers.has("0")).toBe(true);
  expect(covers.has("249")).toBe(false);
  expect(covers.size).toBeLessThan(125);
  await last.scrollIntoViewIfNeeded();
  await expect.poll(()=>covers.has("249")).toBe(true);
});

for(const enabled of [true,false]) {
  test("source sign-in stays on the verified server with WebView "+(enabled?"enabled":"disabled"),async ({page})=>{
    // Install the rejection before the first navigation. A still-loading setup
    // catalog would otherwise receive a challenge intended for source 20.
    await setup(page, { openCatalog: false });
    await page.route("**/api/graphql",async route=>{
      const {operationName,variables}=route.request().postDataJSON();
      if(operationName==="FetchSourceManga") {
        expect(variables.input.source).toBe("20");
        return route.fulfill({json:{errors:[{message:"403 Forbidden"}]}});
      }
      if(operationName==="GetSourceSignIn") {
        expect(variables.id).toBe("20");
        return route.fulfill({json:{data:{source:{id:"20",homeUrl:"https://fixture.example/catalog"},settings:{kcefEnabled:enabled}}}});
      }
      return route.fallback();
    });
    await page.goto("/browse/20?query=Keep&page=2");
    const link=page.getByRole("link",{name:"Sign in to source"});
    if (enabled) {
      await expect(link).toHaveAttribute("href",server+"/api/v1/webview#"+encodeURIComponent("https://fixture.example/catalog"));
      await expect(link).toHaveAttribute("target","_blank");
    } else {
      await expect(page.getByText(/WebView to be enabled/)).toBeVisible();
      await expect(link).toHaveCount(0);
    }
    await expect(page.getByRole("textbox",{name:"Search manga in source"})).toHaveValue("Keep");
    expect(new URL(page.url()).searchParams.get("page")).toBe("2");
  });
}

test("source default radios keep arrow keys, checked state and system colors", async ({ page }) => {
  const { log } = await setup(page);
  await button(page, "Default collection").click();
  const radios = page.getByRole("dialog").getByRole("radio");
  await expect(radios.first()).toBeChecked();
  await radios.first().press("ArrowDown");
  await expect(radios.nth(1)).toBeFocused();
  await expect(radios.nth(1)).toBeChecked();
  await expect(radios.first()).not.toBeChecked();
  await expect(radios.first()).toHaveCSS("border-radius", "50%");
  await page.emulateMedia({ forcedColors: "active" });
  await expect(radios.nth(1)).not.toHaveCSS("appearance", "none");
  await radios.nth(1).press("ArrowUp");
  await expect(radios.first()).toBeChecked();
  await button(page, "Cancel").click();
  expect(log.writes).toEqual([]);
});

async function globalResults(page:Page,delay?:Promise<void>) {
  const data=await setup(page);
  data.books[2].sourceId="20";
  data.books[4].sourceId="20";
  await page.route("**/api/graphql",async route=>{
    const {operationName,variables}=route.request().postDataJSON();
    if(operationName!=="FetchSourceManga")return route.fallback();
    const id=String(variables.input.source);
    if(id==="20")await delay;
    const mangas=data.books.filter(b=>b.sourceId===id).map(b=>({...b,thumbnailUrl:null}));
    return route.fulfill({json:{data:{fetchSourceManga:{mangas,hasNextPage:false}}}});
  });
  await page.goto("/browse/search?q=Moon");
  await expect(button(page,"Choose books")).toBeVisible();
  if(!delay)await expect(button(page,"Add Snow to library")).toBeVisible();
  return data;
}

for(const width of [1024,1440]) test("global review groups sources and requires both edition approvals at "+width, async({page},info)=>{
  await page.setViewportSize({width,height:width===1024?768:900});
  const {books,log}=await globalResults(page);
  await button(page,"Choose books").press("Enter");
  const dialog=page.getByRole("dialog",{name:"Add books"});
  await expect(dialog.getByText("Summer Rain")).toHaveCount(0);
  const check=(name:RegExp)=>dialog.getByRole("checkbox",{name});
  await check(/Blue.*Moonlit/).check();
  await check(/Gold.*Moonlit/).check();
  const save=button(page,"Add to library (2)");
  await expect(save).toBeDisabled();
  await check(/Add edition #2 anyway/).check();
  await expect(save).toBeDisabled();
  await check(/Add edition #3 anyway/).check();
  await check(/Fantasy/).check();
  await expect(save).toBeEnabled();
  await page.screenshot({path:info.outputPath("global-review.png"),animations:"disabled"});
  expect(log.writes).toEqual([]);
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("2 of 2 added")).toBeVisible();
  await expect(button(page,"Done")).toBeFocused();
  expect(log.writes).toEqual([2,3]);
  expect(log.patches).toEqual([2,3]);
  expect(books.slice(1,3).map(b=>b.categories)).toEqual([[1,2],[1,2]]);
  await button(page,"Done").click();
  await expect(button(page,"Add Moonlit to library")).toHaveCount(0);
  await expect(button(page,"Choose books")).toBeFocused();
});

test("global review never inserts later sources into an open batch",async({page})=>{
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve});
  const {log}=await globalResults(page,gate);
  const dialog=page.getByRole("dialog",{name:"Add books"});
  try{
    await button(page,"Choose books").click();
    await dialog.getByRole("checkbox",{name:/Starlight/}).check();
  }finally{release()}
  await expect(page.locator(".catalog-strip").getByText("Snow")).toBeVisible();
  await expect(dialog.getByText("Snow")).toHaveCount(0);
  await expect(button(page,"Add to library (1)")).toBeEnabled();
  await page.keyboard.press("Escape");
  await button(page,"Choose books").click();
  await expect(dialog.getByRole("checkbox",{name:/Gold.*Snow/})).toBeVisible();
  expect(log.writes).toEqual([]);
});

for(const kind of ["changed source","category failure","changed marker","changed URL"]) test("global review handles "+kind,async({page})=>{
  const {log,books}=await globalResults(page);
  await button(page,"Choose books").click();
  const dialog=page.getByRole("dialog",{name:"Add books"});
  await dialog.getByRole("checkbox",{name:/Starlight/}).check();
  await dialog.getByRole("checkbox",{name:/Snow/}).check();
  if(kind==="changed source")books[4].sourceId=sourceId;
  if(kind==="changed URL")books[4].url="/replacement";
  if(kind==="category failure")log.fail=5;
  if(kind==="changed marker")log.switchAfter=4;
  await button(page,"Add to library (2)").click();
  await expect(page.getByText(kind==="changed marker"?"0 of 2 added":"1 of 2 added")).toBeVisible();
  expect(log.writes).toEqual(kind==="category failure"?[4,5]:[4]);
  expect(books[0].categories).toEqual([1]);
  await expect(page.getByText(/Not confirmed/).first()).toBeVisible();
  if(kind==="category failure"){
    await button(page,"Done").click();
    await expect(page.locator(".catalog-book").filter({hasText:"Snow"}).getByText("In Library")).toBeVisible();
  }
});

test("a failed collection assignment still refreshes membership when nothing was confirmed",async({page})=>{
  const {log}=await setup(page);
  log.fail=4;
  await button(page,"Add books").click();
  await page.getByRole("checkbox",{name:"Starlight"}).check();
  await button(page,"Add to library (1)").click();
  await expect(page.getByText("0 of 1 added")).toBeVisible();
  await expect(page.getByText(/Starlight .*Not confirmed/)).toBeVisible();
  await button(page,"Done").press("Enter");
  await expect(page.locator(".catalog-book").filter({hasText:"Starlight"}).getByText("In Library")).toBeVisible();
  expect(log.writes).toEqual([4]);
  expect(log.patches).toEqual([4]);
});

test("a changed URL after membership prevents the collection write",async({page})=>{
  const {books,log}=await globalResults(page);
  await page.route("**/api/graphql",async route=>{
    if(route.request().postDataJSON().operationName==="ToggleMangaLibrary")books[3].url="/replaced";
    await route.fallback();
  });
  await button(page,"Choose books").click();
  await page.getByRole("checkbox",{name:/Starlight/}).check();
  await button(page,"Add to library (1)").click();
  await expect(page.getByText("0 of 1 added")).toBeVisible();
  await expect(page.getByText(/Not confirmed/)).toBeVisible();
  expect(log.writes).toEqual([4]);
  expect(log.patches).toEqual([]);
});

for (const language of Object.keys(translations)) for (const desktop of [false, true]) {
  test("translated Discover and scoped catalog · " + language + (desktop ? " desktop" : " web"), async ({ page }, info) => {
    const copy = (await import("../../src/locales/discover/discover-" + language)).default;
    if (desktop) await desktopPreview(page, 1024, 768, "dark", language);
    else await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(({ language, server, desktop }) => {
      localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: {
        language, serverBaseUrl: server, activeProfileId: "one", profiles: [{ id: "one", name: "Test", url: server }],
        colorPalette: desktop ? "ember" : "forest", themeMode: desktop ? "dark" : "light", reducedMotion: true,
        mockMode: false, connectionStatus: "connected",
      }}));
    }, { language, server, desktop });
    const { log } = await setup(page, { openCatalog: false });
    const loaded: string[] = [];
    page.on("request", r => {
      if (r.resourceType() === "script" && /\/(DiscoverCopy|DiscoverControls|discover-\w\w)-/.test(r.url())) loaded.push(r.url());
    });
    await page.goto("/library");
    await expect(page.locator(".yomi-library-header h1").first()).toBeVisible();
    expect(loaded).toHaveLength(0);
    await page.goto("/browse/sources");
    const visibility = button(page, copy.visibility);
    await expect(visibility).toBeVisible();
    expect(loaded.filter(url => url.includes("DiscoverCopy-"))).toHaveLength(1);
    expect(loaded.filter(url => url.includes("DiscoverControls-"))).toHaveLength(1);
    expect(loaded.filter(url => url.includes("/discover-"))).toHaveLength(language === "en" ? 0 : 1);
    const title = page.getByRole("searchbox", { name: copy.titles, exact: true });
    await title.fill("رحلة 海辺");
    await expect(title).toHaveCSS("direction", "rtl");
    await expect(page.locator(".bookstreet em")).toHaveText(copy.hero.split("*")[1]);
    await visibility.press("Enter");
    const dialog = page.getByRole("dialog", { name: copy.visibility });
    await dialog.getByRole("checkbox", { name: "Blue · EN" }).check();
    await dialog.getByRole("searchbox").fill("not-a-source");
    await expect(dialog.getByRole("status")).toHaveText(copy.noMatch);
    await page.keyboard.press("Escape");
    await expect(visibility).toBeFocused();
    await expect(title).toHaveValue("رحلة 海辺");
    const blue = page.getByRole("link", { name: copy.browse.replace("{name}", "Blue"), exact: true });
    await expect(blue).toBeVisible();
    if (["de","ja","ru"].includes(language)) await page.screenshot({ path: info.outputPath("discover-" + language + ".png") });
    await blue.click();
    await expect(button(page, copy.defaults)).toBeVisible();
    const search = page.getByRole("textbox", { name: copy.sourceSearch, exact: true });
    for (const value of ["رحلة 海辺", "Moon"]) {
      await search.fill(value);
      const aligned = await search.evaluate(input => {
        const icon = input.parentElement!.querySelector("svg")!.getBoundingClientRect();
        const box = input.getBoundingClientRect();
        const css = getComputedStyle(input);
        return css.direction === "rtl" ? icon.left >= box.right - parseFloat(css.paddingRight)
          : icon.right <= box.left + parseFloat(css.paddingLeft);
      });
      expect(aligned).toBe(true);
    }
    await search.press("Enter");
    await expect(button(page, copy.pinSearch)).toBeEnabled();
    await expect(page.getByRole("button", { name: copy.addBook.replace("{name}", "Snow"), exact: true })).toBeVisible();
    expect(log.searches).toEqual([sourceId]);
    expect(log.writes).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  });
}

for(const desktop of [false,true]) for(const reduce of [false,true]) {
  test("source pin follows its group and keeps keyboard focus · desktop="+desktop+" reduce="+reduce,async({page},info)=>{
    if(desktop) await desktopPreview(page,1024,768,"dark");
    await page.emulateMedia({reducedMotion: reduce?"reduce":"no-preference"});
    await page.addInitScript(({server,reduce})=>localStorage.setItem("yomikura-settings",JSON.stringify({
      version:0,state:{serverBaseUrl:server,mockMode:false,connectionStatus:"connected",activeProfileId:"one",
        profiles:[{id:"one",name:"First",url:server}],reducedMotion:reduce,themeMode:"light",colorPalette:"forest"}
    })),{server,reduce});
    const { log }=await setup(page,{openCatalog:false});
    await page.goto("/browse/sources");
    const pin=button(page,"Pin Green"), unpin=button(page,"Unpin Green");
    await expect(pin).toBeVisible();
    await page.evaluate(()=>{
      const moves:string[]=[];
      (window as any).moves=moves;
      const animate=Element.prototype.animate;
      Element.prototype.animate=function(frames,options){
        if(this.closest(".yomi-source-catalog")) moves.push(this.tagName + ":" + this.textContent);
        return animate.call(this,frames,options);
      };
    });
    await pin.press("Enter");
    await expect(unpin).toBeFocused();
    await expect(unpin).toHaveAttribute("aria-pressed","true");
    await expect(page.getByRole("region",{name:"Pinned sources",exact:true}).getByRole("link",{name:"Browse Green"})).toBeVisible();
    expect(await page.evaluate(()=>(window as any).moves.some((name:string)=>/^(A|BUTTON):/.test(name)))).toBe(false);
    await unpin.press("Space");
    await expect(pin).toBeFocused();
    await expect(pin).toHaveAttribute("aria-pressed","false");
    expect(await page.evaluate(()=>(window as any).moves.some((name:string)=>name.includes("Green")))).toBe(!reduce);
    await pin.press("Space");
    await expect(unpin).toBeFocused();
    expect(log.writes).toEqual([]);
    await expect(page.getByRole("button",{name:/uninstall/i})).toHaveCount(0);
    if(reduce) await page.screenshot({path:info.outputPath("pinned-"+(desktop?"desktop":"web")+".png")});
    await page.locator('[data-nav-destination="history"]:visible').first().click();
    await expect(page).toHaveURL(/history$/);
    await page.locator('[data-nav-destination="discover"]:visible').first().click();
    await expect(unpin).toBeVisible();
  });
}

for(const language of Object.keys(translations))for(const desktop of [true,false]){
  test("catalog stop and results in "+language+" desktop="+desktop,async({page},info)=>{
    const catalog=(await import("../../src/locales/discover/discover-"+language)).default;
    const copy=(await import("../../src/locales/collections/collections-"+language)).default;
    if(desktop)await desktopPreview(page,1024,768,"dark",language);
    else await page.setViewportSize({width:1024,height:768});
    await page.addInitScript(({language,server,desktop})=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      language,serverBaseUrl:server,activeProfileId:"one",profiles:[{id:"one",name:"Test",url:server}],
      mockMode:false,connectionStatus:"connected",themeMode:desktop?"dark":"light",reducedMotion:true
    }})),{language,server,desktop});
    const {log,books}=await setup(page,{openCatalog:false});
    books[3].title="رحلة 海辺";
    const requests:string[]=[];
    page.on("request",request=>{
      if(/\/(CollectionCopy|collections-[a-z]{2})-/.test(request.url()))requests.push(request.url());
    });
    await page.goto("/browse/"+sourceId);
    await expect(button(page,catalog.defaults)).toBeVisible();
    expect(requests).toEqual([]);
    await button(page,catalog.defaults).click();
    const dialog=page.getByRole("dialog");
    await expect(dialog.getByRole("radio",{name:copy.batchInherit})).toBeVisible();
    expect(requests.filter(url=>url.includes("/CollectionCopy-"))).toHaveLength(1);
    expect(requests.filter(url=>url.includes("/collections-"))).toHaveLength(language==="en"?0:1);
    await page.keyboard.press("Escape");
    await button(page,catalog.add).click();
    await expect(dialog.getByText(copy.batchCollections)).toBeVisible();
    await expect(dialog.getByRole("checkbox",{name:"Moonlit (#2)",exact:true})).toBeVisible();
    await expect(dialog.getByRole("checkbox",{name:"Moonlit (#3)",exact:true})).toBeVisible();
    await dialog.getByRole("checkbox",{name:books[3].title}).check();
    await dialog.getByRole("checkbox",{name:"Snow"}).check();
    log.hold=true;
    const submit=button(page,copy.title+" (2)");
    await submit.press("Enter");
    await expect.poll(()=>log.hold).toBe(false);
    try {
      await expect(submit).toBeFocused();
      await page.keyboard.press("Enter");
      await button(page,copy.batchStop).press("Enter");
      await expect(dialog.getByRole("status")).toHaveText(copy.batchStopping);
      await expect(dialog.getByRole("status")).toBeInViewport();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeVisible();
      if(["de","ja","ru"].includes(language))await page.screenshot({path:info.outputPath("stop.png")});
    } finally {log.release()}
    await expect(dialog).toHaveAccessibleName(copy.batchResults);
    await expect(dialog.getByText(copy.batchCount.replace("{added}","1").replace("{total}","2"))).toBeVisible();
    await expect(dialog).toContainText(copy.batchAdded);
    await expect(dialog).toContainText(copy.batchSkipped);
    await expect(dialog.getByText(books[3].title,{exact:true})).toHaveCSS("direction","rtl");
    await expect(dialog.getByRole("button").last()).toBeFocused();
    expect(log.writes).toEqual([4]);
  });
}

for (const palette of ["ember","forest","sakura","moonstone"]) for (const themeMode of ["light","dark"]) {
  test("OPDS feed contrast and keyboard fallback · "+palette+" "+themeMode, async({page},info)=>{
    await page.setViewportSize({width:1024,height:768});
    await page.addInitScript(({palette,themeMode,server})=>{
      localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
        mockMode:false,reducedMotion:true,activeProfileId:"one",serverBaseUrl:server,
        profiles:[{id:"one",name:"Test",url:server}],connectionStatus:"connected",colorPalette:palette,themeMode
      }}));
      Object.defineProperty(navigator,"clipboard",{value:undefined});
    },{palette,themeMode,server});
    await setup(page,{openCatalog:false});
    await page.goto("/settings/advanced");
    const panel=page.locator("#advanced-opds").locator("..");
    await panel.getByRole("button",{name:"Copy URL"}).press("Enter");
    await expect(panel.getByRole("status")).toContainText("Clipboard unavailable");
    const result=await new AxeBuilder({page}).include("#advanced-opds + div").withRules(["color-contrast"]).analyze();
    expect(result.violations.flatMap(v=>v.nodes.map(n=>[n.target,n.failureSummary]))).toEqual([]);
    const address=panel.getByRole("textbox",{name:"OPDS feed",exact:true});
    await expect(address).toHaveValue(server+"/api/opds/v1.2");
    await expect(address).toHaveAttribute("readonly","");
    await address.focus();
    await page.keyboard.press("Control+a");
    expect(await address.evaluate(node=>{
      const field=node as HTMLInputElement;
      return field.value.slice(field.selectionStart!,field.selectionEnd!);
    })).toBe(server+"/api/opds/v1.2");
    await expect(panel.getByRole("link",{name:"Open feed"})).toHaveAttribute("href",server+"/api/opds/v1.2");
    if(palette==="ember")await page.screenshot({path:info.outputPath("feed.png")});
  });
}
test("demo does not advertise a live OPDS address",async({page})=>{
  await desktopPreview(page,1024,768,"light");
  await page.goto("/settings/advanced");
  await expect(page.locator("#advanced-opds")).toBeVisible();
  await expect(page.locator('a[href*="/api/opds/"]')).toHaveCount(0);
  await expect(button(page,"Copy URL")).toHaveCount(0);
});

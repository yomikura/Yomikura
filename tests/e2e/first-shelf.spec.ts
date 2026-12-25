import { expect, test, type Page } from "@playwright/test";
import { desktopPreview } from "./fixtures/desktopPreview";
import { mockSdk } from "../../src/api/graphql/mockSdk";

const server = "http://127.0.0.1:45791";
async function openShelf(page: Page, mode: "empty" | "resume" | "new" | "failed" | "finished" | "hidden" | "desktop" | "no-chapters", language="en") {
  await page.addInitScript(({ server, mode,language }) => {
    const marker = "11111111-1111-4111-8111-111111111111";
    localStorage.setItem("yomikura-library-sessions-v1", JSON.stringify({ [server]: { marker } }));
    if (mode==="desktop" || !localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0,
      state: { language, serverBaseUrl: server, mockMode: false, themeMode: "dark", connectionStatus: "connected",
        showReadingSpirit: mode !== "hidden", autoDownloadCount: 0 } }));
  }, { server, mode,language });
  await page.route(server+"/demo/**",r=>r.fulfill({path:"public/demo/paper-garden.webp",headers:{"Access-Control-Allow-Origin":"*"}}));
  await page.route(server+"/api/v1/manga/7/chapter/1/page/*",r=>r.fulfill({path:"public/demo/paper-garden-page.webp",headers:{"Access-Control-Allow-Origin":"*"}}));
  let added=false;
  const writes:string[]=[];
  await page.route("**/api/graphql", async route => {
    const { operationName: name, variables } = route.request().postDataJSON();
    const chapter = { id: 42, name: "A first meeting", mangaId: 7, chapterNumber: 1, sourceOrder: 1,
      isRead: mode === "finished", lastPageRead: mode === "resume" ? 1 : 0, pageCount: 4, lastReadAt: String(Date.now()) };
    const book = { id: 7, title: "The Paper Garden", author: "Yomikura", genre: ["Fantasy"], thumbnailUrl: "/demo/paper-garden.webp",
      unreadCount: chapter.isRead ? 0 : 1, downloadCount: 0, chapters: { totalCount: 1 }, categories: { nodes: [] },
      lastReadChapter: mode === "resume" || mode === "finished" ? chapter : null };
    const nodes = !added && ["empty", "hidden", "desktop"].includes(mode) ? [] : [book];
    const local={...book,url:"/local/garden",sourceId:"0",source:{name:"Local"},initialized:true,
      inLibrary:added,chapters:{totalCount:1,nodes:[chapter]}};
    if(name==="ToggleMangaLibrary" || name==="UpdateMangaCategories"){
      expect(variables.input.id).toBe(7);
      writes.push(name);
      if(name==="ToggleMangaLibrary")added=variables.input.patch.inLibrary;
      return route.fulfill({json:{data:name==="ToggleMangaLibrary"?{updateManga:{manga:{...local,inLibrary:added}}}:
        {updateMangaCategories:{manga:{id:7}}}}});
    }
    const pageInfo = { hasNextPage: false, endCursor: null };
    if (name === "GetReadingChapters" && mode === "failed") return route.abort();
    const method = (mockSdk as unknown as Record<string, (args: unknown) => Promise<unknown>>)[name];
    const data = name === "GetReadingChapters" && mode==="no-chapters" ? {chapters:{nodes:[],pageInfo,totalCount:0}}
      : name === "YomikuraLibraryIdentity" ? {metas:{nodes:[{key:"yomikura.library.identity.v1",value:"11111111-1111-4111-8111-111111111111"}]}}
      : name === "GetChapter" ? {chapter:{...chapter,manga:{title:book.title,chapters:{edges:[{node:chapter}]}}}}
      : name === "FetchChapterPages" ? {fetchChapterPages:{pages:[0,1,2,3].map(i=>server+"/api/v1/manga/7/chapter/1/page/"+i)}}
      : name === "GetCategories" ? {categories:{nodes:[]}}
      : name === "GetSourceFilters" ? {source:{id:"0",name:"Local",filters:[]}}
      : name === "FetchSourceManga" ? {fetchSourceManga:{hasNextPage:false,mangas:[local]}}
      : name === "GetMigrationManga" || name === "GetMangaDetails" ? {manga:local}
      : name === "GetSources" ? {sources:{nodes:[{id:"0",name:"Local",lang:"localsourcelang"}],pageInfo,totalCount:1}}
      : name === "GetLibrary" ? { mangas: { nodes, pageInfo, totalCount: nodes.length } }
      : name === "GetReadingChapters" ? { chapters: { nodes: [chapter], pageInfo, totalCount: 1 } }
      : name === "GetServerSettings" ? { settings: { localSourcePath: "/server/local" } }
      : method ? await method(variables ?? {}) : { __typename: "Query" };
    await route.fulfill({ json: { data } });
  });
  await page.goto("/library");
  await expect(page.locator(".first-shelf")).toBeVisible();
  return writes;
}

test("an empty web shelf explains server import and returns from demo to the original server", async ({ page }) => {
  await openShelf(page, "empty");
  const local = page.getByRole("button", { name: /Open local comics/ });
  await local.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Local comics" });
  await expect(dialog).toContainText("/server/local");
  await expect(dialog.locator('input[type="file"]')).toHaveCount(0);
  await expect(dialog.getByRole("link", { name: "Open Local source" })).toHaveAttribute("href", "/browse/0");
  await page.keyboard.press("Escape");
  await expect(local).toBeFocused();
  await page.getByRole("button", { name: "Try the demo library" }).click();
  await expect(page.locator(".yomi-demo-notice")).toBeVisible();
  await expect(page.locator(".first-shelf")).toHaveCount(0);
  await page.getByRole("button", { name: "Connect your library" }).click();
  await expect(local).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("yomikura-settings")!).state.serverBaseUrl)).toBe(server);
});

test("narrow layouts keep the original mascot and all actions reachable", async ({ page }) => {
  await openShelf(page, "empty");
  for (const [width, height] of [[320, 568], [390, 844], [1280, 720], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator(".shelf-painting img")).toHaveAttribute("src", "identity/spirit-reading-ember.webp");
    await expect(page.getByRole("button", { name: "Try the demo library" })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole("button", { name: "Switch light and dark" }).click();
  await expect(page.locator(".shelf-painting")).toHaveCSS("background-image", /first-shelf-day/);
  await page.getByRole("button", { name: "Search and organize library" }).click();
  await expect(page.getByRole("searchbox", { name: "Search library" })).toBeVisible();
});

test("hiding the reading spirit retains the first-book actions", async ({ page }) => {
  await openShelf(page, "hidden");
  await expect(page.locator(".shelf-painting")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Discover books" })).toHaveAttribute("href", "/browse/sources");
});

for (const [mode, action] of [["new", "Start reading"], ["resume", "Resume"], ["finished", "Read again"]] as const) {
  test("single book shelf offers " + action, async ({ page }) => {
    await openShelf(page, mode);
    await expect(page.getByRole("link", { name: action, exact: true })).toHaveAttribute("href", "/reader/42");
    await expect(page.getByRole("link", { name: "Book details" })).toHaveAttribute("href", "/manga/7");
    if (mode === "resume") await expect(page.locator(".shelf-feature")).toContainText("Page 2 of 4");
  });
}

test("a missing chapter list never creates a speculative reader link", async ({ page }) => {
  const failed = page.waitForEvent("requestfailed", req => req.postData()?.includes("GetReadingChapters") ?? false);
  await openShelf(page, "failed");
  await failed;
  await expect(page.locator('.shelf-feature a[href^="/reader/"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Book details" })).toBeVisible();
});

test("a verified empty chapter list has a next step without a retry loop",async({page})=>{
  await openShelf(page,"no-chapters");
  const feature=page.locator(".shelf-feature");
  await expect(feature.getByRole("status")).toContainText("Open Book details");
  await expect(feature.getByRole("button",{name:"Retry"})).toHaveCount(0);
  await expect(feature.locator('a[href^="/reader/"]')).toHaveCount(0);
});

test("failed first chapter request retries once and reaches a readable page",async({page},info)=>{
  await page.setViewportSize({width:1024,height:768});
  await openShelf(page,"failed");
  const feature=page.locator(".shelf-feature");
  const retry=feature.getByRole("button",{name:"Retry"});
  await expect(feature.getByRole("status")).toContainText("Couldn’t load the chapter list");
  await page.screenshot({path:info.outputPath("first-retry.png")});
  let release!:()=>void;
  const held=new Promise<void>(resolve=>release=resolve);
  let requests=0;
  await page.route("**/api/graphql",async route=>{
    if(route.request().postDataJSON().operationName!=="GetReadingChapters")return route.fallback();
    requests++;
    await held;
    return route.fulfill({json:{data:{chapters:{nodes:[{
      id:42,name:"A first meeting",chapterNumber:1,mangaId:7,sourceOrder:1,isRead:false,lastPageRead:0,pageCount:4,
    }],totalCount:1,pageInfo:{hasNextPage:false,endCursor:null}}}}});
  });
  await retry.focus();
  await page.keyboard.press("Enter");
  try{
    await expect(feature.getByRole("status")).toContainText("Loading chapters");
    await expect(retry).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(feature.locator('a[href^="/reader/"]')).toHaveCount(0);
  }finally{release()}
  const start=feature.getByRole("link",{name:"Start reading"});
  await expect(start).toBeFocused();
  expect(requests).toBe(1);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/reader\/42$/);
  const image=page.locator('[data-reader-chapter="42"][data-reader-page="0"] img').first();
  await expect(image).toHaveCSS("opacity","1");
  expect(await image.evaluate((el:HTMLImageElement)=>el.naturalWidth)).toBeGreaterThan(0);
});

test("Local alone explains how to find online catalogs without installing anything",async({page},info)=>{
  await openShelf(page,"empty");
  await page.getByRole("link",{name:"Discover books"}).click();
  await expect(page.locator(".yomi-discover-guide")).toContainText("using an extension");
  await expect(page.getByRole("link",{name:"Add sources"})).toHaveAttribute("href","/browse/extensions");
  await expect(page.getByRole("link",{name:"Browse Local"})).toHaveAttribute("href","/browse/0");
  await page.screenshot({path:info.outputPath("first-discover.png")});
});

test("Desktop waits for folder verification, retries in place and never copies on its own",async({page},info)=>{
  await desktopPreview(page,1024,768,"light","en",true);
  await openShelf(page,"desktop");
  await page.evaluate(()=>{
    const host=window as any;
    const bridge=host.__TAURI_INTERNALS__;
    const original=bridge.invoke.bind(bridge);
    host.lookups=0;host.copies=0;
    bridge.invoke=async(cmd:string,args:unknown)=>{
      if(cmd==="get_local_import_target"){
        if(++host.lookups===1){
          await new Promise<void>(resolve=>host.rejectFolder=resolve);
          throw Error("test unavailable");
        }
        if(host.lookups===3)await new Promise<void>(resolve=>host.finishFolder=resolve);
        return {path:host.lookups===3?"C:/Changed/local":"C:/Sample/local",supportsEpub:false};
      }
      if(cmd.startsWith("import_local"))host.copies++;
      return original(cmd,args);
    };
  });
  const open=page.getByRole("button",{name:/Open local comics/});
  await open.click();
  const dialog=page.getByRole("dialog",{name:"Local comics"});
  await expect.poll(()=>page.evaluate(()=>(window as any).lookups)).toBe(1);
  await expect(dialog.getByRole("status")).toContainText("Checking");
  await expect(dialog.locator("input,ol")).toHaveCount(0);
  await page.evaluate(()=>(window as any).rejectFolder());
  await expect(dialog.getByRole("alert")).toContainText("couldn’t confirm the folder");
  await expect(dialog.locator("input")).toHaveCount(0);
  const refresh=dialog.getByRole("button",{name:"Refresh import destination"});
  await refresh.press("Enter");
  await expect(dialog.getByText("C:/Sample/local")).toBeVisible();
  await expect(dialog.locator('input[type="file"]').first()).toBeVisible();
  await expect(refresh).toBeFocused();
  const instructions=dialog.getByRole("region",{name:"Server folder instructions"});
  await expect(instructions.locator("ol")).toBeHidden();
  await instructions.locator("summary").press("Enter");
  await expect(instructions.locator("ol")).toBeVisible();
  await instructions.locator("summary").press("Enter");
  expect(await page.evaluate(()=>[(window as any).lookups,(window as any).copies])).toEqual([2,0]);
  await page.screenshot({path:info.outputPath("first-folder.png")});
  const upload=dialog.locator('input[type="file"]').first();
  await upload.setInputFiles({name:"chapter.cbz",mimeType:"application/zip",buffer:Buffer.from("sample")});
  const submit=dialog.getByRole("button",{name:"Import to Local source"});
  await expect(submit).toBeEnabled();
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve);
  await page.route("**/api/graphql",async route=>{
    if(route.request().postDataJSON().operationName!=="GetServerSettings")return route.fallback();
    await gate;
    return route.fulfill({json:{data:{settings:{localSourcePath:"/changed/local"}}}});
  });
  await refresh.press("Enter");
  try {
    await expect(dialog.getByText("Checking the Local source…")).toBeVisible();
    await expect(dialog.getByText("C:/Sample/local")).toHaveCount(0);
    await expect(submit).toBeDisabled();
    await expect(dialog.locator('input[webkitdirectory]')).toBeDisabled();
    await submit.evaluate(el=>el.closest("form")!.requestSubmit());
  } finally {release()}
  await expect.poll(()=>page.evaluate(()=>(window as any).lookups)).toBe(3);
  await expect(submit).toBeDisabled();
  await expect(dialog.locator('input[webkitdirectory]')).toBeDisabled();
  await page.evaluate(()=>(window as any).finishFolder());
  await expect(dialog.getByText("C:/Changed/local")).toBeVisible();
  await expect(submit).toBeDisabled();
  await expect(dialog.getByText("chapter.cbz")).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).copies)).toBe(0);
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
});

for(const desktop of [false,true]){
  test("first story from an empty shelf to the first page · "+(desktop?"Desktop":"Web"),async({page},info)=>{
    if(desktop)await desktopPreview(page,1024,768,"light","en",true);
    else await page.setViewportSize({width:1440,height:900});
    const writes=await openShelf(page,desktop?"desktop":"empty");
    await page.screenshot({path:info.outputPath("shelf-"+(desktop?"desktop":"web")+".png")});
    await page.getByRole("link",{name:"Discover books"}).click();
    await page.getByRole("link",{name:"Browse Local",exact:true}).click();
    await page.getByRole("button",{name:"Add The Paper Garden to library"}).click();
    expect(writes).toEqual([]);
    await page.getByRole("button",{name:"Save to library",exact:true}).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.locator('[data-nav-destination="library"]:visible').first().click();
    const start=page.getByRole("link",{name:"Start reading",exact:true});
    await expect(start).toHaveAttribute("href","/reader/42");
    await start.press("Enter");
    const image=page.locator('[data-reader-chapter="42"][data-reader-page="0"] img').first();
    await expect(image).toHaveCSS("opacity","1");
    expect(await image.evaluate((el:HTMLImageElement)=>el.naturalWidth)).toBeGreaterThan(0);
    expect(writes).toEqual(["ToggleMangaLibrary","UpdateMangaCategories"]);
    await page.screenshot({path:info.outputPath("first-page-"+(desktop?"desktop":"web")+".png")});
  });
}

type LookoutTheme = { language?:string; palette?:string; light?:boolean; system?:boolean; reduce?:boolean; hidden?:boolean };
async function firstConnection(page:Page,options:LookoutTheme={}) {
  const {language="en",palette="ember",light=false,system=false,reduce=false,hidden=false}=options;
  await page.emulateMedia({colorScheme:light?"light":"dark",reducedMotion:"no-preference"});
  await page.addInitScript(({server,language,palette,light,system,reduce,hidden})=>{
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      language, serverBaseUrl:server, mockMode:false,connectionStatus:"connected",
      activeProfileId:"default",profiles:[{id:"default",name:"Fixture",url:server}],
      showReadingSpirit:!hidden,themeMode:system?"system":light?"light":"dark",colorPalette:palette,reducedMotion:reduce,
    }}));
  },{server,language,palette,light,system,reduce,hidden});
  await openShelf(page,hidden?"hidden":"empty");
  const link=page.locator(".shelf-location");
  await expect(link).toBeVisible();
  await expect(link.locator(".lookout")).toHaveAttribute("data-pose","connected");
  return link;
}

for(const desktop of [false,true])test("Lookout follows real failed and successful probes · Desktop "+desktop,async({page},info)=>{
  if(desktop)await desktopPreview(page,1024,768,"dark");
  else await page.setViewportSize({width:1280,height:800});
  const link=await firstConnection(page);
  const pose=link.locator(".lookout");
  const size=()=>link.evaluate(el=>[el.clientWidth,el.clientHeight]);
  const original=await size();
  expect(original).toEqual([170,40]);
  await expect(link).toHaveAccessibleName("Connection");
  await expect(link).toHaveAccessibleDescription(/connected/i);
  expect(await pose.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0);
  await link.press("Enter");
  await expect(page).toHaveURL(/settings\/connection/);
  const testButton=page.locator("#connection-test");
  await expect(testButton).toBeEnabled();
  let waiting!:()=>void;
  const gate=()=>new Promise<void>(resolve=>waiting=resolve);
  let blocked=gate(), fail=true, calls=0;
  await page.route("**/api/graphql",async route=>{
    const req=route.request().postDataJSON();
    if(req.operationName!=="ConnectionTest"&&!/query\s+ConnectionTest/.test(req.query))return route.fallback();
    calls++;
    await blocked;
    if(fail)return route.abort("connectionrefused");
    return route.fulfill({json:{data:{__typename:"Query",aboutServer:{name:"Suwayomi-Server"}}}});
  });
  await page.evaluate(()=>{
    const record:string[]=[];
    (window as any).lookoutRecord=record;
    const observer=new MutationObserver(()=>record.push(document.querySelector(".shelf-location .lookout")?.getAttribute("data-pose")??"gone"));
    observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:["data-pose"]});
  });
  try{
    await testButton.press("Enter");
    await expect(testButton).toBeFocused();
    await expect(testButton).toBeDisabled();
    await page.keyboard.press("Enter");
    await expect(pose).toHaveAttribute("data-pose","checking");
    await expect(page.locator(".yomi-settings-status .lookout")).toHaveAttribute("data-pose","checking");
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/library$/);
    await expect(link).toBeFocused();
    await expect(link).toHaveAccessibleName("Checking…");
    expect(await size()).toEqual(original);
    await link.screenshot({path:info.outputPath("checking.png")});
    waiting();
    await expect(pose).toHaveAttribute("data-pose","disconnected");
    await expect(link).toHaveAccessibleName("Reconnect");
    expect(await size()).toEqual(original);
    await link.screenshot({path:info.outputPath("disconnected.png")});
    blocked=gate(); fail=false;
    await page.locator(".yomi-offline-notice button").click();
    await expect(pose).toHaveAttribute("data-pose","reconnecting");
    await expect(link).toHaveAccessibleName("Reconnecting…");
    expect(await size()).toEqual(original);
    expect(await pose.evaluate(el=>el.getAnimations({subtree:true}).map(a=>(a as CSSAnimation).animationName).sort()))
      .toEqual(["lookout-follow","lookout-listen","lookout-wind"]);
    await link.screenshot({path:info.outputPath("reconnecting.png")});
    waiting();
    await expect.poll(()=>page.evaluate(()=>(window as any).lookoutRecord)).toContain("restored");
    await expect(pose).toHaveAttribute("data-pose","connected");
    expect(await size()).toEqual(original);
    expect(await pose.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0);
    expect(calls).toBe(2);
    await link.screenshot({path:info.outputPath("connected.png")});
  }finally{waiting()}
});

const colors = {
  ember:["#ce502a","#ffe5a1","#ffb074","#512c21"],
  sakura:["#c43e6d","#ffe4ef","#ffbad0","#512139"],
  forest:["#598443","#e5ffc3","#bed998","#254124"],
  moonstone:["#7662c4","#f0edff","#c9c6ff","#39335b"],
};
for(const [palette,expected] of Object.entries(colors)) for(const light of [false,true]) {
  test("Lookout colors and system appearance · "+palette+" "+(light?"light":"dark"), async({page},info)=>{
    await page.setViewportSize({width:1024,height:768});
    const link=await firstConnection(page,{palette,light});
    const frame=link.locator(".lookout");
    const getColors=()=>frame.evaluate(node=>["--scarf","--eyes","--fur"].map(name=>getComputedStyle(node).getPropertyValue(name).trim()));
    await expect.poll(getColors).toEqual([expected[0],expected[1],expected[light?3:2]]);
    await expect(link.locator("svg.lookout-spirit")).toHaveCSS("width","24px");
    await expect(frame).toHaveAttribute("aria-hidden","true");
    await expect(link).toHaveAccessibleName("Connection");
    expect(await frame.evaluate(el=>el.getAnimations({subtree:true}))).toHaveLength(0);
    await page.evaluate(async()=>{await document.fonts.ready;await Promise.all(Array.from(document.images,img=>img.decode().catch(()=>{})))});
    await page.locator(".first-shelf .yomi-library-header").screenshot({path:info.outputPath("toolbar-"+palette+"-"+(light?"light":"dark")+".png")});
    if(palette==="ember") await page.screenshot({path:info.outputPath("library-"+(light?"light":"dark")+".png")});
  });
  test("Lookout switches system appearance · "+palette+" "+(light?"light":"dark"), async({page})=>{
    const link=await firstConnection(page,{palette,light,system:true});
    const fur=()=>link.locator(".lookout").evaluate(el=>getComputedStyle(el).getPropertyValue("--fur").trim());
    await expect.poll(fur).toBe(expected[light?3:2]);
    await page.emulateMedia({colorScheme:light?"dark":"light"});
    await expect.poll(fur).toBe(expected[light?2:3]);
    await expect(link.locator(".lookout")).toHaveAttribute("data-pose","connected");
    expect(await link.locator(".lookout").evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0);
  });
}
test("Lookout respects hidden companion and high contrast",async({page})=>{
  const link=await firstConnection(page,{hidden:true});
  await expect(link.locator(".lookout-spirit")).toHaveCount(0);
  await expect(link.locator(".lookout-plain")).toBeVisible();
  await expect(link).toHaveAccessibleDescription(/connected/i);
  await link.press("Enter");
  await expect(page.locator(".yomi-settings-status .lookout-spirit")).toHaveCount(0);
  await expect(page.locator(".yomi-settings-status .lookout-plain")).toBeVisible();
});
test("Lookout keeps the connection target in forced colors and at high zoom",async({page})=>{
  const link=await firstConnection(page);
  await page.emulateMedia({forcedColors:"active"});
  await expect(link.locator(".lookout-plain")).toBeVisible();
  await expect(link.locator(".lookout-spirit")).toBeHidden();
  for(const width of [1024,820,480,320]){
    await page.setViewportSize({width,height:720});
    await expect(link).toBeInViewport({ratio:1});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});

for(const language of ["en","de","es","fr","it","ja","ko","pt","ru","zh"]) {
  test("Lookout keeps localized labels in the same toolbar slot · "+language, async({page},info)=>{
    await page.setViewportSize({width:1024,height:768});
    await firstConnection(page,{language});
    const link=page.locator(".shelf-location");
    const pose=link.locator(".lookout");
    const assertFit=async()=>{
      const label=link.locator(".lookout-label");
      await page.evaluate(()=>document.fonts.ready);
      await expect.poll(()=>label.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
      expect(await link.evaluate(el=>[el.offsetWidth,el.offsetHeight])).toEqual([172,42]);
      await expect(link).toHaveAccessibleName(await label.innerText());
    };
    await assertFit();
    if(language!=="en")await expect(link.locator(".lookout-label")).not.toHaveText("Connection");
    let online=false, resume!:()=>void;
    const pending=new Promise<void>(resolve=>resume=resolve);
    await page.route("**/api/graphql", async route=>{
      const {operationName,query}=route.request().postDataJSON();
      if (operationName!=="ConnectionTest"&&!/query\s+ConnectionTest/.test(query))return route.fallback();
      if(!online)return route.abort("connectionrefused");
      await pending;
      return route.fulfill({json:{data:{__typename:"Query",aboutServer:{name:"Suwayomi-Server"}}}});
    });
    await link.press("Enter");
    await page.locator("#connection-test").press("Enter");
    await expect(pose).toHaveAttribute("data-pose","disconnected");
    await page.keyboard.press("Escape");
    await expect(link).toBeFocused();
    await assertFit();
    online=true;
    try{
      await page.locator(".yomi-offline-notice button").click();
      await expect(pose).toHaveAttribute("data-pose","reconnecting");
      await assertFit();
      await link.screenshot({path:info.outputPath("retry-"+language+".png")});
    }finally{resume()}
    await expect(pose).toHaveAttribute("data-pose","connected");
  });
}

for (const receipt of ["missing","duplicate","wrong","partial"]) {
  test("desktop import checks the returned archive names · "+receipt,async({page})=>{
    await desktopPreview(page,1024,768,"light","en",true);
    await openShelf(page,"desktop");
    await page.evaluate(receipt=>{
      const host=window as any;
      const bridge=host.__TAURI_INTERNALS__;
      const original=bridge.invoke.bind(bridge);
      host.batches=[];
      bridge.invoke=async(cmd:string,args:any)=>{
        if(cmd==="get_local_import_target")return {path:"C:/Sample/local",supportsEpub:false};
        if(cmd!=="import_local_archives")return original(cmd,args);
        host.batches.push(args.archives.map((a:any)=>a.name));
        if(host.batches.length>1)return {imported:["02.cbz"],error:null};
        if(receipt==="partial")return {imported:["01.cbz"],error:"Simulated copy failure"};
        return {imported:receipt==="wrong"?["01.cbz","other.cbz"]:receipt==="duplicate"?["01.cbz","01.cbz"]:["01.cbz"],error:null};
      };
    },receipt);
    await page.getByRole("button",{name:/Open local comics/}).click();
    const dialog=page.getByRole("dialog",{name:"Local comics"});
    const files=dialog.getByLabel("Archive files",{exact:true});
    await files.setInputFiles(["01.cbz","02.cbz"].map(name=>({name,mimeType:"application/zip",buffer:Buffer.from("sample")})));
    const submit=dialog.getByRole("button",{name:"Import to Local source"});
    await submit.press("Enter");
    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(dialog.getByLabel("Manga title",{exact:true})).toHaveValue("01");
    const batches=()=>page.evaluate(()=>(window as any).batches);
    expect(await batches()).toEqual([["01.cbz","02.cbz"]]);
    if(receipt==="partial"){
      await expect(dialog.getByText("Simulated copy failure")).toBeHidden();
      await dialog.getByText("Technical details",{exact:true}).press("Enter");
      await expect(dialog.getByText("Simulated copy failure")).toBeVisible();
      await expect(dialog.getByText("02.cbz",{exact:true})).toBeVisible();
      await submit.press("Enter");
      await expect(dialog.getByRole("status")).toContainText("copied and verified");
      expect(await batches()).toEqual([["01.cbz","02.cbz"],["02.cbz"]]);
    }else{
      await expect(dialog.getByText(/copied and verified/)).toHaveCount(0);
      await expect(dialog.getByText("01.cbz, 02.cbz",{exact:true})).toBeVisible();
    }
  });
}

for(const [language,open] of [
  ["en","Open local comics"],["de","Lokale Comics öffnen"],["es","Abrir cómics locales"],
  ["fr","Ouvrir des BD locales"],["it","Apri fumetti locali"],["ja","ローカルの漫画を開く"],
  ["ko","로컬 만화 열기"],["pt","Abrir quadrinhos locais"],["ru","Локальные комиксы"],["zh","打开本地漫画"],
])test("translated archive and folder review with a delayed copy · "+language,async({page},info)=>{
  const copy:typeof import("../../src/locales/imports/imports-en").default=(await import("../../src/locales/imports/imports-"+language)).default;
  await desktopPreview(page,1024,768,"light",language,true);
  await openShelf(page,"desktop",language);
  const packs=()=>page.evaluate(()=>performance.getEntriesByType("resource")
    .flatMap(e=>e.name.match(/\/imports-([a-z]{2})-[\w-]+\.js$/)?.[1]??[]));
  expect(await packs()).toEqual([]);
  await page.evaluate(()=>{
    const host=window as any;
    const bridge=host.__TAURI_INTERNALS__;
    const original=bridge.invoke.bind(bridge);
    host.copies=0;
    bridge.invoke=async(cmd:string,args:any)=>{
      if(cmd==="get_local_import_target")return {path:"C:/Sample/local",supportsEpub:false};
      if(cmd!=="import_local_archives")return original(cmd,args);
      host.copies++;
      await new Promise<void>(resolve=>host.completeCopy=resolve);
      return {imported:["test.cbz"],error:null};
    };
  });
  const trigger=page.getByRole("button",{name:new RegExp(open)});
  await trigger.press("Enter");
  const dialog=page.getByRole("dialog");
  const files=dialog.getByLabel(copy.archives,{exact:true});
  await expect(files).toBeVisible();
  expect(await packs()).toEqual(language==="en"?[]:[language]);
  await dialog.getByText(copy.folder,{exact:true}).press("Enter");
  await expect(dialog.getByLabel(copy.select,{exact:true})).toBeVisible();
  await dialog.getByText(copy.folder,{exact:true}).press("Enter");
  const picker=page.waitForEvent("filechooser");
  await files.press("Enter");
  await (await picker).setFiles({name:"test.cbz",mimeType:"application/zip",buffer:Buffer.from("sample")});
  await expect(dialog.getByText("test.cbz",{exact:true})).toBeVisible();
  await dialog.getByLabel(copy.title,{exact:true}).fill("كتاب");
  const submit=dialog.getByRole("button",{name:copy.submit,exact:true});
  await submit.press("Enter");
  const pending=dialog.getByRole("button",{name:copy.copying,exact:true});
  try {
    await expect(pending).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(()=>page.evaluate(()=>(window as any).copies)).toBe(1);
  } finally {await page.evaluate(()=>(window as any).completeCopy?.())}
  await expect(dialog.getByRole("status")).toHaveText(copy.success.replace("{count}","1"));
  expect(await page.evaluate(()=>(window as any).copies)).toBe(1);
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  if(["ru","ja","de"].includes(language))await page.screenshot({path:info.outputPath("import-"+language+".png")});
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});

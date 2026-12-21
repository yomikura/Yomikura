import {expect, test, type Page} from "@playwright/test";
import {mockSdk} from "../../src/api/graphql/mockSdk";
import {desktopPreview} from "./fixtures/desktopPreview";

function hold() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => {release=resolve});
  return {wait,release};
}

for(const control of ["Activity","Quick Open"]) test(control+" can be dismissed before its code arrives",async({page},info)=>{
  await page.setViewportSize({width:1024,height:768});
  await page.route("**/api/graphql",r=>r.abort());
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true,reducedMotion:true}})));
  const gate=hold();
  await page.route(control==="Activity"?/\/ActivityPanel-.*\.js$/:/\/QuickOpen-.*\.js$/,async r=>{
    await gate.wait;await r.continue();
  });
  try {
    await page.goto("/library");
    const trigger=page.getByRole("button",{name:control,exact:true});
    await trigger.press("Enter");
    const waiting=page.locator(".wait-dialog");
    await expect(waiting).toBeVisible();
    await expect(waiting.getByRole("button",{name:"Cancel"})).toBeFocused();
    await expect(waiting.locator(".page-turn i")).toHaveCSS("animation-name","none");
    await page.screenshot({path:info.outputPath(control==="Activity"?"01-activity.png":"02-quick.png")});
    await page.keyboard.press("Escape");
    await expect(waiting).toHaveCount(0);
    await expect(trigger).toBeFocused();
    gate.release();
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await trigger.press("Enter");
    await expect(page.getByRole("dialog",{name:control,exact:true})).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  } finally {gate.release()}
});

async function books(page:Page) {
  const first=hold(), discover=hold();
  let attempts=0, ready=false;
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
    mockMode:false,serverBaseUrl:"http://127.0.0.1:45679",connectionStatus:"connected",themeMode:"light",colorPalette:"forest"
  }})));
  await page.route("**/api/graphql",async r=>{
    const {operationName:name,variables}=r.request().postDataJSON();
    let data:unknown;
    if(name==="GetMangaDetails"){
      await first.wait;
      const {manga}=await mockSdk.GetMangaDetails({id:10001});
      data={manga:{...manga,title:"Test anthology",id:42,initialized:true,chapters:{nodes:ready?manga.chapters.nodes:[]}}};
    } else if(name==="FetchChapters"){
      if(++attempts===1){
        await discover.wait;
        return r.fulfill({json:{errors:[{message:"Source temporarily unavailable"}]}});
      }
      ready=true;
      data={fetchChapters:{chapters:[{id:1}]}};
    } else {
      const handler=(mockSdk as unknown as Record<string,(args:unknown)=>Promise<unknown>>)[name];
      data=handler?await handler(variables):{__typename:"Query"};
    }
    await r.fulfill({json:{data}});
  });
  return {first,discover,attempts:()=>attempts};
}

test("book and chapter discovery expose distinct waits and retry on failure",async({page},info)=>{
  const {first,discover,attempts}=await books(page);
  try {
    await page.goto("/manga/42");
    const wait=page.getByRole("status",{name:"Opening book details…"});
    await expect(wait).toBeVisible();
    await expect(wait.locator(".page-turn i")).toHaveCSS("animation-name","turn-leaf");
    await page.screenshot({path:info.outputPath("03-book.png")});
    first.release();
    await expect(page.getByRole("status",{name:"Loading chapters"})).toBeVisible();
    await expect(page.getByRole("heading",{name:"Test anthology"})).toBeVisible();
    await page.screenshot({path:info.outputPath("04-chapters.png")});
    discover.release();
    const problem=page.getByRole("alert").filter({hasText:"Couldn’t load the chapter list"});
    await expect(problem).toBeVisible();
    await expect(page.locator(".yomi-book-read")).not.toContainText(/no chapters/i);
    await expect(page.locator(".yomi-book-read")).toBeEnabled();
    await page.screenshot({path:info.outputPath("05-recovery.png")});
    await problem.getByRole("button",{name:"Retry",exact:true}).click();
    await expect(page.locator(".yomi-chapter-row").first()).toBeVisible();
    await expect(problem).toHaveCount(0);
    expect(attempts()).toBe(2);
  } finally {first.release();discover.release()}
});

for (const host of ["Web","Desktop"]) test(host+" search shows actual counts and progressively reveals results",async({page},info)=>{
  if(host==="Desktop")await desktopPreview(page,1024,768,"dark");
  else await page.setViewportSize({width:1440,height:900});
  await page.addInitScript(()=>{const saved={mockMode:false,serverBaseUrl:"http://127.0.0.1:45679",connectionStatus:"connected",themeMode:"dark"};
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:saved}))});
  const gates=[hold(),hold()];
  await page.route("**/api/graphql",async r=>{
    const {operationName:name,variables}=r.request().postDataJSON();
    let data:unknown;
    if(name==="GetSources")data={sources:{nodes:["1","2"].map(id=>({id,name:"Source "+id,lang:"en",isNsfw:false,extension:{isInstalled:true}})),pageInfo:{hasNextPage:false},totalCount:2}};
    else if(name==="FetchSourceManga"){
      const id=Number(variables.input.source);
      await gates[id-1].wait;
      data={fetchSourceManga:{mangas:id===1?[{id:1,title:"Winter moon",inLibrary:false}]:[],hasNextPage:false}};
    }else{
      const handler=(mockSdk as unknown as Record<string,(args:unknown)=>Promise<unknown>>)[name];
      data=handler?await handler(variables):{__typename:"Query"};
    }
    await r.fulfill({json:{data}});
  });
  try {
    await page.goto("/browse/search?q=Winter");
    const bar=page.getByRole("progressbar",{name:"Sources checked"});
    await expect(bar).toHaveAttribute("value","0");
    await expect(bar).toHaveAttribute("max","2");
    await expect(page.getByText("Waiting for the first source…")).toBeVisible();
    const placeholder=await page.locator(".wait-layout i").first().boundingBox();
    await page.screenshot({path:info.outputPath("06-search-"+host+".png")});
    gates[0].release();
    await expect(bar).toHaveAttribute("value","1");
    await expect(page.getByText("Winter moon",{exact:true})).toBeVisible();
    await expect(page.locator(".wait-layout")).toHaveCount(0);
    const cover=await page.locator(".catalog-strip .catalog-book").first().boundingBox();
    expect(Math.abs(placeholder!.width-cover!.width)).toBeLessThan(1);
    expect(Math.abs(placeholder!.y-cover!.y)).toBeLessThan(26);
    await page.screenshot({path:info.outputPath("07-results-"+host+".png")});
    gates[1].release();
    await expect(bar).toHaveCount(0);
    await expect(page.getByText("Winter moon",{exact:true})).toBeVisible();
  } finally {gates.forEach(g=>g.release())}
});

test("Quick Open consumes Escape before a pending panel can take its place", async ({page})=>{
  const gate = hold();
  await page.route(/\/QuickOpen-.*\.js$/, async route => { await gate.wait; await route.continue(); });
  await page.route("**/api/graphql", route => route.abort());
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true}})));
  try {
    await page.goto("/library");
    const trigger = page.getByRole("button",{name:"Quick Open",exact:true});
    await trigger.press("Enter");
    const loading = page.locator(".wait-dialog");
    const cancel = loading.getByRole("button",{name:"Cancel"});
    await expect(cancel).toBeFocused();
    await cancel.dispatchEvent("keydown", {key:"Escape", isComposing:true});
    await expect(cancel).toBeFocused();
    // Simulate the module arriving between keydown and the browser's dialog cancel event.
    const handled = await cancel.evaluate(node => !node.dispatchEvent(
      new KeyboardEvent("keydown", {key:"Escape", bubbles:true, cancelable:true})
    ));
    gate.release();
    expect(handled).toBe(true);
    await page.keyboard.press("Alt+3");
    await expect(page).toHaveURL(/\/history$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally { gate.release(); }
});

test("Library actions keep a stable readable target from the first frame", async ({page})=>{
  await page.setViewportSize({width:1280,height:720});
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true}})));
  await page.route("**/api/graphql",route=>route.abort());
  await page.goto("/library");
  const trigger = page.getByRole("button",{name:"Library actions",exact:true});
  await trigger.evaluate(button=>{
    const style=document.createElement("style");
    style.textContent=".yomi-toolbar-panel {animation-play-state: paused!important}";
    document.head.append(style);
    button.click();
  });
  const smart = page.getByRole("button",{name:"Smart collections",exact:true});
  const frames = await smart.evaluate(button=>{
    const panel = button.closest(".yomi-toolbar-panel")!;
    return [0,.5,1].map(fraction=>{
      for (const motion of panel.getAnimations()) if (motion.effect) motion.currentTime = Number(motion.effect.getTiming().duration)*fraction;
      return {top:button.getBoundingClientRect().top,opacity:getComputedStyle(panel).opacity};
    });
  });
  expect(frames[0].opacity).toBe("1");
  expect(new Set(frames.map(f=>f.top)).size).toBe(1);
  await smart.click();
  await expect(page.getByLabel("Collection name")).toBeFocused();
});

test("Quick Open accepts Escape the moment its input mounts", async ({page})=>{
  await page.route("**/api/graphql",route=>route.abort());
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true}})));
  await page.goto("/library");
  const trigger=page.getByRole("button",{name:"Quick Open",exact:true});
  await trigger.focus();
  await page.evaluate(()=>{
    const watch=new MutationObserver(()=>{
      const input=document.querySelector(".quick-open input");
      if (!input) return;
      watch.disconnect();
      const event=new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true});
      document.activeElement?.dispatchEvent(event);
      (window as any).escaped=event.defaultPrevented;
    });
    watch.observe(document.body,{subtree:true,childList:true});
  });
  await page.keyboard.press("Alt+k");
  await expect.poll(()=>page.evaluate(()=>(window as any).escaped)).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Alt+3");
  await expect(page).toHaveURL(/\/history$/);
});

import {desktopPreview} from "./fixtures/desktopPreview";
import {expect, test, type Page} from "@playwright/test";
import {chooseOption} from "./fixtures/themedSelect";
import {installTrackerFixture, trackerFixture} from "./fixtures/tracking";

test.use({ serviceWorkers: "block" });
async function demo(page: Page, experience: object = {}, language = "en") {
  await page.addInitScript(({experience,language})=>{
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings",JSON.stringify({
      version:0,state:{mockMode:true,experience,language},
    }));
  },{experience,language});
}
const search = (page:Page)=>page.getByRole("combobox",{name:"Search settings"});
test("launch choice applies to root only and survives reload, direct links and reset",async({page})=>{
  await demo(page);
  await page.goto("/settings/appearance");
  await chooseOption(page.locator("#nav-start"),"history");
  await page.goto("/");
  await expect(page).toHaveURL(/\/history$/);
  await expect(page).toHaveTitle("History · Yomikura");
  await page.goto("/library");
  await page.reload();
  await expect(page).toHaveURL(/\/library$/);
  await page.goto("/reader/20001");
  await expect(page).toHaveTitle("Reader · Yomikura");
  await expect(page).toHaveURL(/\/reader\/20001$/);
  await page.goto("/settings/appearance");
  await page.getByRole("button",{name:"Reset navigation"}).click();
  await page.goto("/");
  await expect(page).toHaveURL(/\/library$/);
});

test("compact reorder swaps tabs, keeps More accessible and survives resize", async ({page}, info)=>{
  await demo(page);
  await page.setViewportSize({width:375,height:780});
  await page.goto("/settings/appearance#nav-slot-0");
  await expect(page.locator("#nav-slot-0")).toBeFocused();
  await chooseOption(page.locator("#nav-slot-0"),"history");
  await chooseOption(page.locator("#nav-slot-1"),"updates");
  await page.locator("#nav-labels").uncheck();
  await page.locator("#nav-labels").scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath("compact-navigation.png")});
  await page.goto("/history");
  const nav=page.getByRole("navigation",{name:"Mobile navigation"});
  await expect(nav.getByRole("link")).toHaveCount(4);
  await expect(nav.getByRole("link").first()).toHaveAccessibleName("History");
  await expect(nav.getByRole("link").nth(1)).toHaveAccessibleName("Updates");
  await expect(nav.locator("span")).toHaveText(["History"]);
  const more=nav.getByRole("button",{name:"More"});
  await more.click();
  const menu=page.getByRole("dialog",{name:"More destinations"});
  await expect(menu.getByRole("link",{name:"Library"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await more.click();
  await menu.getByRole("link",{name:"Library"}).click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(more).toHaveText("More");
  await more.click();
  await page.setViewportSize({width:1320,height:830});
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole("navigation",{name:"Primary navigation"}).getByRole("link")).toHaveCount(5);
  await page.setViewportSize({width:320,height:690});
  await expect(nav).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expect(page).toHaveURL(/\/library$/);
});

test("right sidebar clears content and hiding Quick Open retains Alt K",async ({page},info)=>{
  await demo(page);
  await page.setViewportSize({width:1280,height:800});
  await page.goto("/settings/appearance");
  await page.locator("#nav-right").check();
  await page.locator("#nav-quick").uncheck();
  await page.goto("/library");
  const rail=page.locator("aside.yomi-sidebar");
  await expect(rail).toBeVisible();
  await expect(rail.getByRole("button",{name:"Quick Open"})).toHaveCount(0);
  await expect.poll(()=>rail.evaluate(el=>el.getBoundingClientRect().right===document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({path:info.outputPath("right-rail.png")});
  await rail.getByRole("button",{name:"Collapse sidebar"}).click();
  await expect.poll(()=>rail.evaluate(el=>el.getBoundingClientRect().width)).toBe(70);
  await expect.poll(()=>page.locator(".yomi-main").evaluate(el=>getComputedStyle(el).paddingRight)).toBe("70px");
  await page.keyboard.press("Alt+k");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+3");
  await expect(page).toHaveURL(/\/history$/);
});

test("localized titles hide private routes and never repeat URL content",async({page})=>{
  await demo(page,{},"es");
  await page.goto("/browse/search?q=private-text");
  await expect(page).toHaveTitle("Descubrir · Yomikura");
  await page.goto("/settings/appearance");
  await expect(page).toHaveTitle("Ajustes · Yomikura");
  const field=page.getByRole("combobox",{name:"Buscar ajustes"});
  await field.fill("pantalla de inicio");
  await field.press("Enter");
  await expect(page.locator("#nav-start")).toBeFocused();
  await page.goto("/settings/privacy");
  await page.locator("#privacy-incognito").check();
  await expect(page).toHaveTitle("Yomikura");
  await page.goto("/manga/42");
  await expect(page).toHaveTitle("Yomikura");
});

test("search follows reader choices and focuses newly mounted settings",async({page})=>{
  await demo(page);
  await page.goto("/settings/appearance");
  const field = search(page);
  for (const phrase of ["Flash interval","protect screen captures","login authentication","fullscreen","linked trackers when"]) {
    await field.fill(phrase);
    await expect(page.getByText("No matching setting.")).toBeVisible();
  }
  for (const [term, id] of [["pause between chapters","read-pauseBetweenChapters"],["flash for e-ink","read-eInkFlash"],["flash interval","read-flashEvery"],["support report","support-preview"],["KOReader","advanced-sync"],["source searches","browse-concurrency"]]) {
    await field.fill(term);
    await field.press("Enter");
    await expect(page.locator("#"+id)).toBeFocused();
    if (id==="read-eInkFlash") await page.locator("#"+id).check();
  }
});

test("unavailable version leaves the verified connection intact in a redacted report",async({page})=>{
  await installTrackerFixture(page,[trackerFixture()]);
  await page.route("**/api/graphql",async route=>{
    if (route.request().postDataJSON().operationName!=="RuntimeInfo") return route.fallback();
    await route.fulfill({status:503,body:"offline"});
  });
  await page.goto("/settings/about#support-preview");
  await expect(page.locator("#support-preview")).toBeFocused();
  await page.locator("#support-preview").click();
  const content=page.getByLabel("Report contents");
  await expect(content).toContainText('"connection": "connected"');
  await expect(content).toContainText('"suwayomi": "Unavailable"');
  await expect(content).not.toContainText("127.0.0.1");
});

for (const extra of [null,true]) test("image cleanup checks skipped targets · "+extra,async({page})=>{
  await installTrackerFixture(page,[trackerFixture()]);
  await page.route("**/api/graphql",async route=>{
    const req=route.request().postDataJSON();
    if(req.operationName!=="ClearTemporaryLibraryImages")return route.fallback();
    await route.fulfill({json:{data:{clearCachedImages:{...req.variables.input,downloadedThumbnails:extra}}}});
  });
  await page.goto("/settings/advanced");
  await page.getByRole("button",{name:"Clear temporary library images"}).click();
  await page.getByRole("alertdialog").getByRole("button",{name:"Clear temporary images"}).click();
  await expect(page.getByRole("status").filter({hasText:extra ? "couldn’t confirm" : "Temporary library images cleared"})).toBeVisible();
});

test("reset onboarding verifies storage and preserves the list of libraries",async({page})=>{
  await installTrackerFixture(page,[trackerFixture()]);
  await page.goto("/settings/advanced");
  const action=page.getByRole("button",{name:"Run setup again",exact:true});
  await expect(action).toBeVisible();
  const state=()=>page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state);
  const profiles=(await state()).profiles;
  await page.evaluate(()=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(name,value){
      if(name.startsWith("yomikura-reset-probe-"))throw new DOMException("Unavailable","QuotaExceededError");
      return write.call(this,name,value);
    };
    (window as any).allowStorage=()=>{Storage.prototype.setItem=write;};
  });
  await action.click();
  await page.getByRole("button",{name:"Reset setup",exact:true}).click();
  await expect(page.getByText(/Device storage is unavailable/)).toBeVisible();
  await expect(page).toHaveURL(/settings\/advanced$/);
  expect((await state()).profiles).toEqual(profiles);
  await page.evaluate(()=>(window as any).allowStorage());
  await action.click();
  await page.getByRole("button",{name:"Reset setup",exact:true}).click();
  await expect(page).toHaveURL(/\/setup$/);
  const after=await state();
  expect(after.profiles).toEqual(profiles);
  expect(after.serverBaseUrl).toBe("");
});

test("a full reset clears navigation choices after two confirmations",async({page})=>{
  await demo(page,{navigation:{start:"downloads",right:true,labels:false}});
  await page.goto("/settings/advanced");
  await page.getByRole("button",{name:"Reset settings",exact:true}).click();
  const dialog=page.getByRole("alertdialog");
  await dialog.getByRole("button",{name:"Continue",exact:true}).click();
  await dialog.getByRole("button",{name:"Reset settings",exact:true}).click();
  await expect(page).toHaveURL(/\/setup$/);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.experience.navigation))
    .toMatchObject({start:"library",right:false,labels:true});
});

test("switching profiles during a support preview discards the old result", async({page})=>{
  await installTrackerFixture(page,[trackerFixture(),trackerFixture({backend:"http://127.0.0.1:45678"})]);
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  let hold=false,waiting=false;
  await page.route("**/api/graphql",async route=>{
    if (!hold || route.request().postDataJSON().operationName!=="RuntimeInfo") return route.fallback();
    waiting=true;
    await gate;
    await route.fulfill({json:{data:{aboutServer:{version:"v1.2.345",platformInfo:null}}}});
  });
  await page.goto("/settings/about#support-preview");
  await expect(page.locator("#support-preview")).toBeFocused();
  hold=true;
  await page.locator("#support-preview").click();
  await expect.poll(()=>waiting).toBeTruthy();
  await chooseOption(page.getByRole("combobox",{name:"Server profile"}),"second");
  release();
  await expect(page.locator("#support-preview")).toHaveText("Preview support report");
  await expect(page.getByLabel("Report contents")).toHaveCount(0);
});

test("cancelling the final settings reset returns to the original action",async({page})=>{
  await demo(page,{navigation:{start:"downloads",right:true,labels:false}});
  await page.goto("/settings/advanced");
  const trigger=page.getByRole("button",{name:"Reset settings",exact:true});
  await trigger.press("Enter");
  const dialog=page.getByRole("alertdialog");
  await dialog.getByRole("button",{name:"Continue",exact:true}).press("Enter");
  await expect(dialog.getByRole("button",{name:"Reset settings",exact:true})).toBeVisible();
  await expect(dialog.getByRole("button",{name:"Cancel",exact:true})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(/settings\/advanced$/);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.experience.navigation.start)).toBe("downloads");
});

for (const language of ["en","de","es","fr","it","pt","ru","ja","ko","zh"]) {
  test("translated reset review and keyboard cancellation · "+language,async({page},info)=>{
    const copy=(await import("../../src/locales/preferences/preferences-"+language)).default;
    await demo(page,{},language);
    await page.setViewportSize({width:1024,height:768});
    await page.goto("/settings/advanced");
    const reset=page.getByRole("button",{name:copy.resetAll,exact:true});
    await expect(reset).toBeVisible();
    const setup=page.getByRole("button",{name:copy.setupAgain,exact:true});
    await setup.press("Enter");
    const dialog=page.getByRole("alertdialog");
    await expect(dialog).toContainText(copy.setupDetail);
    await page.keyboard.press("Escape");
    await expect(setup).toBeFocused();
    await reset.press("Enter");
    await expect(dialog).toContainText(copy.resetDetail);
    await expect(dialog.getByRole("button").first()).toBeFocused();
    await dialog.getByRole("button").last().press("Enter");
    await expect(dialog).toContainText(copy.resetFinalDetail);
    await expect(dialog.getByRole("button").first()).toBeFocused();
    await expect(dialog.getByRole("button",{name:copy.resetAll,exact:true})).toBeInViewport({ratio:1});
    if(["ja","de","ru"].includes(language))await page.screenshot({path:info.outputPath("review.png")});
    await page.keyboard.press("Escape");
    await expect(reset).toBeFocused();
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.language)).toBe(language);
  });
}

for(const takeover of ["none","scroll","focus"])test("settings search preserves a late result until user input · "+takeover,async({page})=>{
  await demo(page);
  await page.setViewportSize({width:1024,height:768});
  await page.goto("/settings/reader");
  const field=page.locator('input[role="combobox"]');
  await field.fill("Run setup again");
  await page.getByRole("option").filter({hasText:"Run setup again"}).click();
  const setup=page.locator("#setup-again");
  await expect(setup).toBeFocused();
  const panel=page.locator(".yomi-settings-content");
  if(takeover==="focus")await field.focus();
  if(takeover==="scroll")await panel.dispatchEvent("wheel",{deltaY:-120});
  await panel.evaluate(async (el,move)=>{
    if(move)el.scrollTop=0;
    const block=document.createElement("div");
    block.style.height="1200px";
    el.lastElementChild!.prepend(block);
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  },takeover!=="none");
  if(takeover==="none"){
    await expect(setup).toBeInViewport({ratio:1});
    await expect(setup).toBeFocused();
  }else{
    await expect(setup).not.toBeInViewport();
    if(takeover==="focus")await expect(field).toBeFocused();
  }
});

for(const leave of [false,true])test("delayed Desktop setup failure keeps the selected screen · leave "+leave,async({page})=>{
  await desktopPreview(page,1024,768,"light");
  await page.addInitScript(()=>{
    const win=window as any;
    const host=win.__TAURI_INTERNALS__,invoke=host.invoke;
    win.stops=0;
    host.invoke=(cmd:string,args:any)=>{
      if(cmd!=="stop_backend")return invoke(cmd,args);
      win.stops++;
      return new Promise((_,reject)=>{win.failStop=()=>reject(new Error("Private folder name"))});
    };
  });
  await page.goto("/settings/advanced");
  const setup=page.locator("#setup-again");
  await setup.press("Enter");
  await page.getByRole("button",{name:"Reset setup",exact:true}).press("Enter");
  await expect.poll(()=>page.evaluate(()=>(window as any).stops)).toBe(1);
  if(leave){
    await page.locator("#settings-tab-reader").click();
    await expect(setup).toHaveCount(0);
  }
  else {
    await expect(setup).toBeFocused();
    await expect(setup).toBeDisabled();
    await page.keyboard.press("Enter");
  }
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await page.evaluate(()=>(window as any).failStop());
  await expect(page.getByRole("alert").filter({hasText:"Couldn’t confirm the reset"})).toBeVisible();
  await expect(page.getByText(/Private folder name/)).toHaveCount(0);
  if(leave)await expect(page).toHaveURL(/settings\/reader$/);
  else await expect(setup).toBeFocused();
  expect(await page.evaluate(()=>(window as any).stops)).toBe(1);
});

test("a labelled More destination never covers its neighbour with a duplicate hint", async ({ page }, info) => {
  await demo(page);
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto("/history");
  const nav = page.getByRole("navigation", { name: "Mobile navigation" });
  await nav.getByRole("button", { name: "More" }).click();
  const menu = page.getByRole("dialog", { name: "More destinations" });
  const settings = menu.getByRole("link", { name: "Settings" });
  await expect(settings.getByText("Settings", { exact: true })).toBeVisible();
  await settings.hover();
  await expect(menu.locator("a[data-tooltip]")).toHaveCount(0);
  const quick = menu.getByRole("button", { name: "Quick Open", exact: true });
  await expect(quick).toHaveAttribute("aria-keyshortcuts", "Alt+K");
  await expect(quick).toContainText("Alt K");
  await expect(quick).not.toHaveAttribute("data-tooltip", /.*/);
  await page.screenshot({ path: info.outputPath("more.png") });
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await settings.click();
  await expect(page).toHaveURL(/\/settings(?:\/|$)/);
});

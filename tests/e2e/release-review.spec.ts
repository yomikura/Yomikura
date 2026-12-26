import {test,expect,type Page} from "@playwright/test";

const sample=[
  "- Pick up where you left off: Return to the same spot after checking another chapter.",
  "- Smarter downloads: Keep verified pages for a retry.",
  "- A quieter reading room: Reduce motion across reader controls.",
  "- More: <strong>this is plain text</strong>",
].join("\n");
async function desktop(page:Page,themeMode="dark",version="2.0.0",body=sample,language="en",showReadingSpirit=true,palette?:string){
  await page.route("**/api/graphql",r=>r.abort());
  await page.addInitScript(({themeMode,version,body,language,showReadingSpirit,palette})=>{
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{language,showReadingSpirit,mockMode:true,activeProfileId:"default",serverBaseUrl:"http://127.0.0.1:4567",connectionStatus:"connected",themeMode,colorPalette:palette??(themeMode==="dark"?"ember":"moonstone")}}));
    let token=0;
    Object.assign(window,{
      __TAURI_INTERNALS__:{
        metadata:{currentWindow:{label:"main"},currentWebview:{label:"main"}},transformCallback:()=>++token,
        unregisterCallback(){},async invoke(cmd:string){
          if(cmd==="get_desktop_preferences")return {preferences:{protectContent:false,requireUnlock:false,closeToTray:false},locked:false};
          if(cmd==="plugin:event|listen")return ++token;
          if(cmd==="check_stable_desktop_update"){
            sessionStorage.setItem("checked","1");
            return {rid:++token,currentVersion:"1.0.26",version:sessionStorage.getItem("version")||version,rawJson:{channel:"stable"},body};
          }
          if(cmd==="owned_backend_port")return null;
          if(cmd==="notification_permission")return "default";
          if(cmd.startsWith("plugin:updater|")){
            sessionStorage.setItem("updater",cmd);
            throw new Error("Fixture denies native handoff");
          }
          return null;
        }
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__:{unregisterListener(){}}
    });
  },{themeMode,version,body,language,showReadingSpirit,palette});
  await page.goto("/library");
}
const offer=(page:Page)=>page.getByRole("button",{name:"Update",exact:true});
const dialog=(page:Page)=>page.getByRole("dialog",{name:"An update awaits",exact:true});
for(const [w,h,theme] of [[1440,900,"dark"],[1024,768,"light"]] as const){
  test("Desktop release review is keyboard-safe and version scoped at "+w,async({page},info)=>{
    await page.setViewportSize({width:w,height:h});
    await desktop(page,theme);
    await offer(page).click();
    const review=dialog(page);
    await expect(review).toBeVisible();
    await expect(review.getByText("v2.0.0",{exact:true})).toBeVisible();
    await expect(review.getByRole("listitem")).toHaveCount(3);
    await expect(review.getByRole("button",{name:"Download & restart"})).toBeInViewport();
    await expect(review.getByRole("button",{name:"Close update details"})).toBeFocused();
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForTimeout(320);
    await page.screenshot({path:info.outputPath("release.png")});
    await page.keyboard.press("Tab");
    await expect(review.locator("summary")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(review.locator(".release-prose")).toContainText("<strong>this is plain text</strong>");
    await expect(review.locator(".release-prose strong")).toHaveCount(0);
    const skip=review.getByRole("button",{name:"Skip this version"});
    await skip.click();
    await expect(review.getByRole("button",{name:"Cancel"})).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(skip).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(offer(page)).toBeFocused();
    await offer(page).click();
    await skip.click();
    await review.getByRole("button",{name:"Skip v2.0.0"}).click();
    await expect(review).toHaveCount(0);
    await expect(offer(page)).toHaveCount(0);
    await page.evaluate(()=>sessionStorage.removeItem("checked"));
    await page.reload();
    await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("checked"))).toBe("1");
    await expect(page.locator(".yomi-book-grid")).toBeVisible();
    await expect(offer(page)).toHaveCount(0);
    await page.evaluate(()=>window.dispatchEvent(new Event("yomikura-check-updates")));
    await offer(page).click();
    await review.getByRole("button",{name:"Remind me tomorrow"}).click();
    await expect(offer(page)).toHaveCount(0);
    await page.evaluate(()=>sessionStorage.setItem("version","2.0.1"));
    await page.reload();
    await expect(offer(page)).toBeVisible();
    expect(await page.evaluate(()=>sessionStorage.getItem("updater"))).toBeNull();
  });
}

test("a replaced offer closes review and failure never claims installation",async({page})=>{
  await desktop(page,"dark","2.2.0","");
  await offer(page).click();
  await expect(dialog(page).getByText("Before you update")).toBeVisible();
  await page.evaluate(()=>{
    sessionStorage.setItem("version","2.2.1");
    window.dispatchEvent(new Event("yomikura-check-updates"));
  });
  await expect(offer(page)).toBeVisible();
  await expect(page.getByText("v2.2.1",{exact:true})).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await offer(page).click();
  await dialog(page).getByRole("button",{name:"Download & restart"}).click();
  await expect(dialog(page).getByRole("alert")).toBeInViewport();
  await expect(dialog(page).getByRole("alert").locator("..")).toBeFocused();
  expect(await page.evaluate(()=>sessionStorage.getItem("updater"))).toBe("plugin:updater|download");
});

test("About and the shell share one offer through replacement and deferral",async({page})=>{
  await desktop(page);
  await expect(offer(page)).toBeVisible();
  await page.getByRole("link",{name:"Settings",exact:true}).click();
  await page.getByRole("button",{name:"About",exact:true}).click();
  const notes=page.getByRole("button",{name:"What’s new",exact:true});
  await notes.click();
  await expect(dialog(page)).toBeVisible();
  await page.evaluate(()=>{
    sessionStorage.setItem("version","2.0.1");
    window.dispatchEvent(new Event("yomikura-check-updates"));
  });
  const about = page.locator(".yomi-settings");
  await expect(about.getByText("Update available · v2.0.1",{exact:true})).toBeVisible();
  await expect(about.getByText(/v2\.0\.0\b/)).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(0);
  await notes.click();
  await dialog(page).getByRole("button",{name:"Remind me tomorrow"}).click();
  await expect(notes).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".yomi-settings")).toHaveCount(0);
  await expect(offer(page)).toHaveCount(0);
  expect(await page.evaluate(()=>sessionStorage.getItem("updater"))).toBeNull();
});

test("short screens preserve changelog access and keyboard actions in reduced motion",async({page})=>{
  await page.setViewportSize({width:1024,height:620});
  await page.emulateMedia({reducedMotion:"reduce"});
  await desktop(page,"light","2.4.1","- "+("Long title ".repeat(40))+"\n"+sample.repeat(8));
  await offer(page).click();
  const review=dialog(page);
  await expect(review).toHaveCSS("animation-name","none");
  await expect(review.getByRole("button",{name:"Download & restart"})).toBeInViewport();
  await review.locator("summary").press("Enter");
  await expect(review.locator("details[open]")).toBeVisible();
  expect(await review.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThan(2);
  await page.keyboard.press("Escape");
  await expect(offer(page)).toBeFocused();
});

for(const [lang,open,heading] of [
  ["de","Aktualisieren","Ein Update ist da"],
  ["es","Actualizar","Hay una actualización"],
  ["fr","Mettre à jour","Mise à jour disponible"],
  ["it","Aggiorna","Aggiornamento disponibile"],
  ["ja","更新","新しいバージョンがあります"],
  ["ko","업데이트","새 버전이 있습니다"],
  ["pt","Atualizar","Atualização disponível"],
  ["ru","Обновить","Доступно обновление"],
  ["zh","更新","有新版本可用"],
]) {
  test("localized release actions stay readable on tablet in "+lang,async({page},info)=>{
    await page.setViewportSize({width:1024,height:768});
    await desktop(page,"light","2.0.0",sample,lang);
    await page.getByRole("button",{name:open,exact:true}).click();
    const review=page.getByRole("dialog",{name:heading,exact:true});
    await expect(review).toBeVisible();
    await page.evaluate(()=>document.fonts.ready);
    const actions=review.locator("footer button");
    await expect(actions).toHaveCount(3);
    for(const button of await actions.all()){
      await expect(button).toBeInViewport({ratio:1});
      expect(await button.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    }
    expect(await review.locator(".release-scroll").evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    await expect(review).not.toContainText("offer_");
    await page.screenshot({path:info.outputPath("release-"+lang+".png"),animations:"disabled"});
    await actions.first().press("Enter");
    await expect(review.locator("footer [role=status]")).toContainText("2.0.0");
    await page.keyboard.press("Escape");
    await expect(actions.first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(review).toHaveCount(0);
    expect(await page.evaluate(()=>sessionStorage.getItem("updater"))).toBeNull();
  });
}

test("the Desktop release uses a landscape when the companion is hidden",async({page},info)=>{
  await page.setViewportSize({width:1024,height:768});
  await desktop(page,"dark","2.0.0",sample,"en",false);
  await offer(page).click();
  const art=dialog(page).locator(".release-night");
  await expect(art).toHaveAttribute("src","identity/journal.webp");
  await art.evaluate((image:HTMLImageElement)=>image.decode());
  await page.screenshot({path:info.outputPath("landscape.png"),animations:"disabled"});
  await page.keyboard.press("Escape");
  await expect(offer(page)).toBeFocused();
});

test("cancelling a delayed release review cannot start the installation",async({page})=>{
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve});
  await page.route(/\/ReleaseReview-.*\.js$/,async route=>{await gate;await route.continue()});
  try{
    await desktop(page);
    await offer(page).press("Enter");
    const wait=page.locator(".wait-dialog");
    await expect(wait.getByRole("button",{name:"Cancel"})).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(offer(page)).toBeFocused();
    release();
    await page.waitForLoadState("networkidle");
    await expect(dialog(page)).toHaveCount(0);
    expect(await page.evaluate(()=>sessionStorage.getItem("updater"))).toBeNull();
  } finally {release()}
});

// Exercise the real frontend updater wrapper against a synthetic event channel.
// This fixture never contacts a feed, writes a package or starts a process.
async function holdUpdate(page: Page) {
  await page.evaluate(()=>{
    const host=window as any;
    const bridge=host.__TAURI_INTERNALS__;
    const invoke=bridge.invoke.bind(bridge);
    host.downloads=0;
    host.installs=0;
    host.restarts=0;
    bridge.invoke=async(cmd:string,args:any)=>{
      if(cmd==="plugin:updater|download"){
        host.downloads++;
        host.channel=args.onEvent;
        return new Promise((resolve,reject)=>{
          host.verified=()=>resolve(65);
          host.rejectUpdate=()=>reject(new Error("Signature verification failed"));
        });
      }
      if(cmd==="plugin:updater|install"){
        host.installs++;
        return new Promise(resolve=>host.installerReturned=resolve);
      }
      if(cmd==="plugin:process|restart"){
        host.restarts++;
        return new Promise((_,reject)=>host.restartFailed=()=>reject(new Error("Restart denied")));
      }
      return invoke(cmd,args);
    };
  });
}
const room=(page:Page)=>page.locator(".update-room");
const startUpdate=async(page:Page,language="en",theme="dark",spirit=true,palette="ember")=>{
  await page.setViewportSize({width:1024,height:768});
  await desktop(page,theme,"2.3.7",sample,language,spirit,palette);
  await holdUpdate(page);
  await page.locator('button[aria-haspopup="dialog"]').filter({has:page.locator(".lucide-sparkles")}).first().click();
  const review=page.locator(".release-review");
  await expect(review).toBeVisible();
  expect(await page.evaluate(()=>(window as any).downloads)).toBe(0);
  await review.locator("footer button").last().press("Enter");
  await expect(room(page)).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>(window as any).downloads)).toBe(1);
};
async function bytes(page:Page,total?:number,chunk=3400000){
  await page.evaluate(({total,chunk})=>{
    const send=(window as any).channel.onmessage;
    send({event:"Started",data:{contentLength:total}});
    send({event:"Progress",data:{chunkLength:chunk}});
  },{total,chunk});
}
test("Reading Room follows native stages and never invents a verified relaunch",async({page},info)=>{
  await startUpdate(page);
  const progress=room(page).getByRole("progressbar");
  await expect(progress).not.toHaveAttribute("aria-valuenow",/.+/);
  await bytes(page,8000000);
  await expect(progress).toHaveAttribute("aria-valuenow","42.5");
  await expect(room(page)).toContainText("v2.3.7");
  await expect(room(page)).toContainText("3.4 MB");
  await expect(room(page).locator("[data-lit]")).toHaveCount(15);
  await expect(page.getByRole("button",{name:"Hide progress"})).toBeFocused();
  await page.screenshot({path:info.outputPath("room.png"),animations:"disabled"});
  await page.keyboard.press("Escape");
  await expect(room(page)).toHaveCount(0);
  await page.getByRole("button",{name:"Update progress",exact:true}).click();
  await expect(progress).toHaveAttribute("aria-valuenow","42.5");
  await page.evaluate(()=>(window as any).channel.onmessage({event:"Finished"}));
  await expect(room(page)).toHaveAttribute("data-step","verify");
  await expect(progress).not.toHaveAttribute("aria-valuenow",/.+/);
  expect(await page.evaluate(()=>(window as any).installs)).toBe(0);
  await page.evaluate(()=>(window as any).verified());
  await expect.poll(()=>page.evaluate(()=>(window as any).installs)).toBe(1);
  await expect(room(page)).toHaveAttribute("data-step","install");
  await page.evaluate(()=>(window as any).channel.onmessage({event:"Progress",data:{chunkLength:45}}));
  await expect(room(page)).toHaveAttribute("data-step","install");
  await page.evaluate(()=>(window as any).installerReturned());
  await expect(room(page)).toHaveAttribute("data-step","restart");
  await expect(room(page)).not.toContainText("Update complete");
  await page.evaluate(()=>(window as any).restartFailed());
  await expect(room(page)).toHaveCount(0);
  await expect(page.getByRole("alert").first()).toContainText("usual shortcut");
  await expect(page.getByText(/was installed|Update complete/)).toHaveCount(0);
  expect(await page.evaluate(()=>[(window as any).downloads,(window as any).installs,(window as any).restarts])).toEqual([1,1,1]);
});
test("Reading Room retry and late progress are isolated after verification rejection",async({page})=>{
  await startUpdate(page);
  await bytes(page);
  const progress=room(page).getByRole("progressbar");
  await expect(progress).not.toHaveAttribute("aria-valuenow",/.+/);
  await expect(room(page)).not.toContainText("%");
  await page.evaluate(()=>{
    const host=window as any;
    host.old=host.channel.onmessage;
    host.channel.onmessage({event:"Finished"});
    host.rejectUpdate();
  });
  const review=page.locator(".release-review");
  await expect(review.getByRole("alert")).toContainText("could not be verified");
  await review.getByRole("button",{name:"Retry download"}).press("Enter");
  await expect.poll(()=>page.evaluate(()=>(window as any).downloads)).toBe(2);
  await bytes(page,100,30);
  await page.evaluate(()=>(window as any).old({event:"Finished"}));
  await expect(progress).toHaveAttribute("aria-valuenow","30");
  expect(await page.evaluate(()=>(window as any).installs)).toBe(0);
});
for(const [i,language] of ["en","de","es","fr","ru","ja","pt","ko","zh","it"].entries()){
  test("Reading Room accessible presentation · "+language,async({page},info)=>{
    const theme=["dark","light","system"][i%3];
    const colorScheme=i%2?"light":"dark";
    const palette=["ember","sakura","moonstone","forest"][i%4];
    await page.emulateMedia({reducedMotion:"reduce",colorScheme});
    await startUpdate(page,language,theme,language!=="it",palette);
    await expect(page.locator("html")).toHaveAttribute("data-palette",palette);
    await bytes(page,8000000);
    await expect(room(page).getByRole("progressbar")).toHaveAttribute("aria-valuenow","42.5");
    await expect(room(page).locator('li[aria-current="step"]')).toHaveCount(1);
    await expect(room(page)).not.toContainText("room_");
    expect(await room(page).evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    if(language==="it")await expect(room(page).locator(".update-scene")).toHaveCount(0);
    await page.screenshot({path:info.outputPath("room-"+language+".png"),animations:"disabled"});
    await page.emulateMedia({forcedColors:"active",reducedMotion:"reduce"});
    await page.setViewportSize({width:512,height:360});
    await expect(room(page).getByRole("status")).toBeVisible();
    await expect(room(page).locator(".update-scene")).toBeHidden();
    await bytes(page);
    expect(await room(page).evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==="running").length)).toBe(0);
    await page.keyboard.press("Escape");
    await expect(room(page)).toHaveCount(0);
    expect(await page.evaluate(()=>(window as any).installs)).toBe(0);
  });
}

test("Reading Room from About reopens one transfer and follows system appearance",async({page},info)=>{
  await page.setViewportSize({width:1024,height:768});
  await page.emulateMedia({colorScheme:"dark"});
  await desktop(page,"system","2.4.3",sample,"en",true,"forest");
  await holdUpdate(page);
  await expect(offer(page)).toBeVisible();
  await page.getByRole("link",{name:"Settings",exact:true}).click();
  await page.getByRole("button",{name:"About",exact:true}).click();
  const about=page.locator(".yomi-settings");
  const start=about.getByRole("button",{name:"Download & Relaunch Update"});
  await start.press("Enter");
  await expect(room(page)).toHaveCount(1);
  await expect.poll(()=>page.evaluate(()=>(window as any).downloads)).toBe(1);
  await bytes(page,100,49);
  await expect(room(page).getByRole("progressbar")).toHaveAttribute("aria-valuenow","49");
  await expect(room(page).locator(".release-night")).toBeVisible();
  await page.emulateMedia({colorScheme:"light"});
  await expect(room(page).locator(".release-day")).toBeVisible();
  await expect(room(page)).toContainText("v2.4.3");
  await page.keyboard.press("Escape");
  await expect(room(page)).toHaveCount(0);
  const reopen=about.getByRole("button",{name:"Update progress",exact:true});
  await expect(reopen).toBeFocused();
  await reopen.press("Enter");
  await expect(room(page)).toHaveCount(1);
  await page.evaluate(()=>(window as any).channel.onmessage({event:"Progress",data:{chunkLength:52}}));
  await expect(room(page).getByRole("progressbar")).not.toHaveAttribute("aria-valuenow",/.+/);
  await expect(room(page)).not.toContainText("%");
  await page.screenshot({path:info.outputPath("room-about.png"),animations:"disabled"});
  expect(await page.evaluate(()=>[(window as any).downloads,(window as any).installs])).toEqual([1,0]);
});

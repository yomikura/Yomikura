import {test,expect,type Page} from "@playwright/test";

const sample=[
  "- Pick up where you left off: Return to the same spot after checking another chapter.",
  "- Smarter downloads: Keep verified pages for a retry.",
  "- A quieter reading room: Reduce motion across reader controls.",
  "- More: <strong>this is plain text</strong>",
].join("\n");
async function desktop(page:Page,themeMode="dark",version="2.0.0",body=sample,language="en",showReadingSpirit=true){
  await page.route("**/api/graphql",r=>r.abort());
  await page.addInitScript(({themeMode,version,body,language,showReadingSpirit})=>{
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{language,showReadingSpirit,mockMode:true,activeProfileId:"default",serverBaseUrl:"http://127.0.0.1:4567",connectionStatus:"connected",themeMode,colorPalette:themeMode==="dark"?"ember":"moonstone"}}));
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
  },{themeMode,version,body,language,showReadingSpirit});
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

import {test,expect} from "@playwright/test";
import {desktopPreview} from "./fixtures/desktopPreview";
const names={
  en:"Storage",es:"Almacenamiento",fr:"Stockage",de:"Speicher",ja:"ストレージ",
  pt:"Armazenamento",zh:"存储",ru:"Хранилище",it:"Archiviazione",ko:"저장 공간",
};
for(const [language,name] of Object.entries(names))for(const desktop of [false,true]){
  test("Storage guidance and keyboard refresh · "+language+(desktop?" desktop":" web"),async({page},info)=>{
    if(desktop)await desktopPreview(page,1024,768,"light",language);
    else{
      await page.setViewportSize({width:1024,height:768});
      await page.emulateMedia({reducedMotion:"reduce"});
      await page.addInitScript(language=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
        language,mockMode:true,themeMode:"dark",serverBaseUrl:"http://127.0.0.1:4567",connectionStatus:"connected",
      }})),language);
      await page.route("**/api/graphql",route=>route.abort());
    }
    await page.addInitScript(()=>{
      Object.defineProperty(navigator.storage,"estimate",{value:async()=>({usage:9728,quota:10240})});
    });
    await page.goto("/downloads");
    const tabs=page.locator(".dq-tabs");
    const storage=tabs.getByRole("button",{name,exact:true});
    await expect(storage).toBeVisible();
    if(language!=="en")await expect(tabs).not.toContainText(/This device|On server|Downloaded|Activity/);
    if(desktop)await page.evaluate(()=>{
      const host=window as any;
      const api=host.__TAURI_INTERNALS__;
      const original=api.invoke.bind(api);
      host.checks=0;
      api.invoke=async(cmd:string,args:unknown)=>{
        if(cmd!=="desktop_storage_locations")return original(cmd,args);
        const i=++host.checks;
        if(i===2)await new Promise<void>(resolve=>host.release=resolve);
        return {profile:{path:"D:/家/کتاب/Studio",availableBytes:i===1?2048:3584},app:null};
      };
    });
    await storage.focus();
    await storage.press("Enter");
    await expect(storage).toBeFocused();
    const panel=page.locator(".saved-space");
    await expect(panel.locator("#storage-locations-heading")).toBeVisible();
    await expect(panel.getByRole("progressbar",{name:/.+/})).toHaveAttribute("value","9728");
    await expect(panel.getByRole("status")).toContainText(/10\s*%/);
    if(language!=="en")await expect(panel).not.toContainText(/Where your books live|Device storage|Clearing site data|Device copies use|Less than 10|\bdq_/);
    if(desktop)await expect(panel).toContainText("WebView2");
    if(desktop){
      const refresh=panel.locator("header button");
      await expect(refresh).toHaveAttribute("aria-disabled","false");
      const originalLabel=await refresh.innerText();
      await storage.press("Tab");
      await expect(refresh).toBeFocused();
      await refresh.press("Enter");
      await expect(refresh).not.toHaveText(originalLabel);
      await expect(refresh).toHaveAttribute("aria-disabled","true");
      await expect(refresh).toBeFocused();
      await refresh.press("Enter");
      await page.evaluate(()=> (window as any).release());
      await expect(refresh).toHaveText(originalLabel);
      await expect(refresh).toBeFocused();
      expect(await page.evaluate(()=> (window as any).checks)).toBe(2);
      await expect(panel.locator(".storage-free")).toContainText((3.5).toLocaleString(language)+" KiB");
    }
    expect(await page.locator(".dq-tabs,.storage-map,.storage-map header,.storage-map p,.storage-place").evaluateAll(nodes=>
      nodes.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className))).toEqual([]);
    const heading=panel.locator("aside header");
    expect(await heading.evaluate(header=>{
      const h=header.querySelector("h2")!.getBoundingClientRect();
      const icon=header.querySelector("svg")!.getBoundingClientRect();
      return icon.top<h.bottom && icon.bottom>h.top;
    })).toBe(true);
    if(["ru","ja","de"].includes(language))await page.screenshot({path:info.outputPath("storage-"+language+(desktop?"-desktop":"-web")+".png")});
    const privacy=page.locator(".yomi-sidebar .yomi-incognito-switch");
    if(language!=="en")await expect(privacy).not.toHaveAccessibleName("Incognito reading");
    await privacy.focus();
    await page.keyboard.press("Space");
    await expect(privacy).toHaveAttribute("aria-checked","true");
    const banner=page.locator(".yomi-incognito-banner");
    await expect(banner.getByRole("status")).toBeVisible();
    if(language!=="en")await expect(banner).not.toContainText(/Incognito reading is on|Turn off/);
    expect(await banner.evaluate(el=>el.scrollHeight<=el.clientHeight+1)).toBe(true);
    const off=banner.getByRole("button");
    await off.focus();
    await off.press("Enter");
    await expect(privacy).toBeFocused();
    await expect(privacy).toHaveAttribute("aria-checked","false");
  });
}

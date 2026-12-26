import {test,expect} from "@playwright/test";
import {desktopPreview} from "./fixtures/desktopPreview";
for(const desktop of [false,true])for(const reduced of [false,true]){
 test("return destinations under interruption "+JSON.stringify({desktop,reduced}),async({page})=>{
   const errors:string[]=[];
   page.on("pageerror",error=>errors.push(error.message));
   if(desktop) await desktopPreview(page,1440,900,"light");
   else {
     await page.setViewportSize({width:1440,height:900});
     await page.route("**/api/graphql", r=>r.abort());
     await page.addInitScript(()=>localStorage.setItem("yomikura-settings", JSON.stringify({version:0,state:{serverBaseUrl:"http://127.0.0.1:4567",mockMode:true,connectionStatus:"connected",themeMode:"dark"}})));
   }
   await page.emulateMedia({reducedMotion:reduced?"reduce":"no-preference"});
   await page.goto("/library");
   const settings=page.getByRole("link",{name:"Settings",exact:true});
   const modal=page.getByRole("dialog",{name:"Settings",exact:true});
   const search=modal.getByRole("combobox",{name:"Search settings",exact:true});
   await expect(page.locator(".yomi-book").first()).toBeVisible();
   await settings.press("Enter");
   await expect(search).toBeFocused();
   await page.keyboard.press("Escape");
   await expect(settings).toBeFocused();
   await settings.press("Enter");
   await page.setViewportSize({width:1024,height:768});
   await expect(modal).toHaveCount(1);
   await expect(search).toBeFocused();
   await expect(modal).toBeInViewport();
   const combo=modal.getByRole("combobox",{name:"Language",exact:true});
   await combo.press("Enter");
   await expect(page.getByRole("listbox")).toBeVisible();
   // A resize can dismiss the popup itself. Neither the closing option
   // nor a second Back request should consume an extra history entry.
   await page.setViewportSize({width:1280,height:800});
   await page.keyboard.press("Escape");
   await page.keyboard.press("Escape");
   await expect(modal).toHaveCount(0);
   await expect(settings).toBeFocused();
   await page.goForward();
   await expect(search).toBeFocused();
   await page.mouse.click(3,3);
   await expect(modal).toHaveCount(0);
   await expect(settings).toBeFocused();
   await page.goForward();
   await expect(modal).toBeVisible();
   await page.goBack();
   await expect(page).toHaveURL(/\/library$/);
   await expect(settings).toBeFocused();
   for(const route of ["Updates","History","Library"]){
     const link=page.getByRole("navigation",{name:"Primary navigation"}).getByRole("link",{name:route,exact:true});
     await link.press("Enter");
   }
   await expect(page.getByRole("heading",{name:"Library",exact:true})).toBeVisible();
   expect(await page.evaluate(()=>document.querySelectorAll("[aria-modal=true]").length)).toBe(0);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
   expect(errors).toEqual([]);

 });
}
for (const desktop of [false, true]) for (const damage of ["broken", "missing profile", "denied"]) {
  test("settings recovery before connecting · "+damage+" · Desktop "+desktop, async ({page},info) => {
    if (desktop) await desktopPreview(page,1024,768,"light");
    const requests: string[] = [];
    const errors: string[] = [];
    page.on("pageerror",error => errors.push(error.message));
    await page.route("**/api/graphql",route => {
      requests.push(route.request().url());
      return route.abort();
    });
    await page.addInitScript(damage => {
      const key="yomikura-settings";
      if (sessionStorage.getItem("readAgain")) return;
      localStorage.setItem("retained-fixture","intact");
      const raw=damage==="broken"?"{":JSON.stringify({
        state:damage==="denied"?{mockMode:true,language:"en"}:{profiles:[null]},version:0
      });
      localStorage.setItem(key,raw);
      const read=Storage.prototype.getItem;
      (window as any).preserved=()=>read.call(localStorage,key)===raw;
      if (damage==="denied") Storage.prototype.getItem=function(name) {
        if(name===key)throw new DOMException("Denied","SecurityError");
        return read.call(this,name);
      };
    },damage);
    await page.goto("/library");
    if (damage==="denied") {
      await expect(page.getByRole("alert")).toContainText("Couldn’t read settings");
      await expect(page.locator(".yomi-app-shell")).toHaveCount(0);
      await page.screenshot({path:info.outputPath("denied.png")});
    } else {
      await expect(page.getByRole("button",{name:"Skip to library setup"})).toBeVisible();
    }
    expect(await page.evaluate(()=>(window as any).preserved())).toBe(true);
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
    if (damage==="denied") {
      await page.evaluate(()=>sessionStorage.setItem("readAgain","1"));
      await page.getByRole("button",{name:"Reload page"}).press("Enter");
      await expect(page.locator(".yomi-book").first()).toBeVisible();
      expect(await page.evaluate(()=>localStorage.getItem("retained-fixture"))).toBe("intact");
    }
  });
}


for (const desktop of [false,true]) for(const damage of ["unknown settings version","missing endpoint","null endpoint"]) test(damage+" blocks startup without contacting any library · desktop="+desktop,async({page})=>{
  if(desktop)await desktopPreview(page,1024,768,"light");
  const network:string[]=[];
  await page.route("**/api/graphql",route=>{network.push(route.request().url());return route.abort()});
  await page.addInitScript(damage=>{
    const key="yomikura-settings";
    const future=JSON.stringify(damage==="unknown settings version"
      ? {version:1,state:{serverBaseUrl:"https://future.example",extra:"keep"}}
      : {version:0,state:{activeProfileId:"remote",profiles:[{id:"remote",url:"https://remote.example"}],
          serverBaseUrl:damage==="null endpoint"?null:undefined}});
    localStorage.setItem(key,future);
    const calls:string[]=[];
    (window as any).checkVersion=()=>({unchanged:localStorage.getItem(key)===future,calls});
    const host=(window as any).__TAURI_INTERNALS__;
    if(!host)return;
    const original=host.invoke;
    host.invoke=async(cmd:string,args:any)=>{
      if(cmd.startsWith("plugin:fs|")){
        calls.push(cmd);
        if(cmd==="plugin:fs|exists")return true;
        if(cmd==="plugin:fs|read_text_file")return Array.from(new TextEncoder().encode(JSON.stringify({
          version:0,state:{serverBaseUrl:"https://old.example"},
        })));
        return null;
      }
      return original(cmd,args);
    };
  },damage);
  await page.goto("/library");
  await expect(page.getByRole("alert")).toContainText(damage==="unknown settings version"?"version that saved them":"no library address");
  await expect(page.locator(".yomi-app-shell")).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Reload page"})).toBeEnabled();
  expect(await page.evaluate(()=>(window as any).checkVersion())).toEqual({unchanged:true,calls:[]});
  expect(network).toEqual([]);
});

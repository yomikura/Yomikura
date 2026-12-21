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
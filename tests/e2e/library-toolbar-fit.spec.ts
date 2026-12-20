import {test,expect} from "@playwright/test";
import {desktopPreview} from "./fixtures/desktopPreview";

for(const [width,height] of [[1024,768],[1280,640],[1440,900]]){
  test("shelf tools remain reachable around a populated Continue reading card at "+width,async({page},info)=>{
    await page.setViewportSize({width,height});
    if(width===1280)await desktopPreview(page,width,height,"dark");
    else await page.addInitScript(()=>{if(!localStorage.getItem("yomikura-settings"))localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      mockMode:true,language:"de",themeMode:"light",colorPalette:"forest",
    }}));});
    await page.goto("/library");
    await expect(page.locator(".yomi-book").first()).toBeVisible();
    for(const name of width===1280?["Display","Filters","Library actions"]:["Ansicht","Filter","Bibliotheksaktionen"]){
      const trigger=page.getByRole("button",{name,exact:true});
      await trigger.press("Enter");
      const panel=page.getByRole("region",{name,exact:true});
      await expect(panel).toBeFocused();
      const inside=async()=>{
        const box=await panel.boundingBox();
        return !!box && box.y>=0 && box.x>=0 && box.y+box.height<=height && box.x+box.width<=width;
      };
      await expect.poll(inside).toBe(true);
      if(name==="Display" || name==="Ansicht"){
        const remember=panel.getByRole("checkbox",{name:/Sammlung merken|Remember last/});
        await remember.focus();
        await page.keyboard.press("Space");
        await expect(remember).toBeChecked();
        await expect(remember).toBeInViewport();
        await expect(panel).toHaveCSS("opacity","1");
        if(width===1024)await page.screenshot({path:info.outputPath("remember-display.png")});
      }
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
    }
    if(width===1024){
      await page.goto("/settings/library");
      const checkbox=page.getByRole("checkbox",{name:"Zuletzt gewählte Sammlung merken"});
      await checkbox.scrollIntoViewIfNeeded();
      await expect(checkbox).toBeInViewport();
      await expect(checkbox).toBeChecked();
      await checkbox.focus();
      await expect(checkbox).toBeFocused();
      const heading=page.locator(".prefs-side h1");
      expect(await heading.evaluate(el=>el.getBoundingClientRect().height/parseFloat(getComputedStyle(el).lineHeight))).toBeLessThan(1.2);
      await page.screenshot({path:info.outputPath("remember-settings.png")});
    }
  });
}

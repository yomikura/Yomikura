import { desktopPreview } from "./fixtures/desktopPreview";
import { expect, test } from "@playwright/test";

for (const desktop of [false,true]) {
  test("empty-state artwork respects privacy, live contrast and reduced motion · desktop="+desktop, async({page},info)=>{
    if(desktop) await desktopPreview(page,1024,768,"dark");
    else {
      await page.setViewportSize({width:1280,height:800});
      await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true,showReadingSpirit:true,reducedMotion:true}})));
    }
    await page.goto("/library");
    const search=page.locator(".yomi-library-header input");
    const empty=page.locator(".yomi-route-empty h2");
    const art=page.locator(".empty-spirit-frame");
    const pose=art.locator("[data-pose]");
    await search.fill("zzzz");
    await expect(pose).toBeVisible();
    await expect(art).toHaveAttribute("aria-hidden","true");
    expect(await art.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0);
    const first=await pose.getAttribute("data-pose");
    await page.emulateMedia({forcedColors:"active",reducedMotion:"reduce"});
    await expect(art).toBeHidden();
    await expect(empty).toBeVisible();
    await expect(search).toBeFocused();
    await page.screenshot({path:info.outputPath("forced-colors.png")});
    await page.emulateMedia({forcedColors:"none",reducedMotion:"reduce"});
    await expect(pose).toHaveAttribute("data-pose",first!);
    const toggle=page.getByRole("switch",{name:"Incognito reading"});
    await toggle.click();
    await expect(toggle).toBeChecked();
    await search.fill("zzzz");
    await expect(empty).toBeVisible();
    await expect(art).toHaveCount(0);
    await search.fill("Garden");
    await expect(page.locator("a.yomi-book")).toHaveCount(1);
    await expect(art).toHaveCount(0);
  });
}

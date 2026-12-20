import {expect,test,type Page} from "@playwright/test";

async function setup(page:Page,enabled=true,palette="ember",theme="dark"){
  await page.setViewportSize({width:1024,height:768});
  await page.addInitScript(({enabled,palette,theme})=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
    mockMode:true,showReadingSpirit:enabled,themeMode:theme,colorPalette:palette,
  }})),{enabled,palette,theme});
}
const spirit=(page:Page)=>page.locator(".empty-spirit-frame [data-pose]");
const search=(page:Page)=>page.locator(".yomi-library-header input");
const nav=(page:Page,name:string)=>page.locator('[data-nav-destination="'+name+'"]:visible').first();

test("the spirit changes on entry, stays through typing, focus, refresh and temporary results",async({page},info)=>{
  await setup(page);
  await page.goto("/library");
  await search(page).fill("zzzz");
  await expect(spirit(page)).toBeVisible();
  const first=await spirit(page).getAttribute("data-pose");
  await expect(spirit(page).locator("..")).toHaveAttribute("aria-hidden","true");
  await search(page).pressSequentially("xzy");
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(spirit(page)).toHaveAttribute("data-pose",first!);
  await search(page).fill("Garden");
  await expect(page.locator("a.yomi-book")).toHaveCount(1);
  await search(page).fill("zzz");
  await expect(spirit(page)).toHaveAttribute("data-pose",first!);
  await nav(page,"history").click();
  await expect(page).toHaveURL(/history$/);
  await nav(page,"library").click();
  await expect(spirit(page)).toBeVisible();
  await expect(spirit(page)).not.toHaveAttribute("data-pose",first!);
  const next=await spirit(page).getAttribute("data-pose");
  await page.getByRole("group",{name:"Library views"}).getByRole("button",{name:"Plan to Read",exact:true}).click();
  await expect(spirit(page)).not.toHaveAttribute("data-pose",next!);
  await expect(spirit(page)).toBeVisible();
  await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>Number.isFinite(a.effect?.getTiming().iterations)).map(a=>a.finished.catch(()=>{}))));
  await page.screenshot({path:info.outputPath("spirit-shelf.png")});
});

test("hidden companion does not request illustrations or take space",async({page})=>{
  await setup(page,false);
  const requests:string[]=[];
  page.on("request",r=>{if(r.url().includes("SpiritIllustration-"))requests.push(r.url())});
  await page.goto("/library");
  await search(page).fill("absent title");
  await expect(page.locator(".yomi-route-empty h2")).toBeVisible();
  await expect(page.locator(".empty-spirit-frame")).toHaveCount(0);
  expect(requests).toEqual([]);
});

for(const palette of ["ember","sakura","forest","moonstone"])for(const theme of ["dark","light"]){
  test("resting spirit follows "+palette+" "+theme+" and system reduced motion",async({page},info)=>{
    await page.emulateMedia({reducedMotion:"reduce"});
    await setup(page,true,palette,theme);
    await page.goto("/downloads");
    const art=spirit(page);
    await expect(art).toBeVisible();
    await expect(art).toHaveCSS("animation-name","none");
    await expect(page.locator("html")).toHaveAttribute("data-palette",palette);
    expect(await art.evaluate(node=>node.getAnimations({subtree:true}).length)).toBe(0);
    await page.screenshot({path:info.outputPath("spirit-"+palette+"-"+theme+".png")});
    const pose=await art.getAttribute("data-pose");
    await nav(page,"library").click();
    await expect(page.locator(".yomi-library-header")).toBeVisible();
    await nav(page,"downloads").click();
    await expect(art).toBeVisible();
    await expect(art).not.toHaveAttribute("data-pose",pose!);
  });
}

for(const [i,season] of ["snow","blossom","chime","maple"].entries()){
  for(const mode of ["light","dark"] as const){
    test("calendar bookplate · "+season+" · system "+mode,async({page},info)=>{
      const palette=["ember","sakura","forest","moonstone"][i];
      await page.clock.setFixedTime(new Date(2026,3*i,15,12));
      await page.emulateMedia({colorScheme:mode,reducedMotion:"reduce"});
      await setup(page,true,palette,"system");
      // Keep the rare visitor reachable in the winter light preview.
      if(season==="snow" && mode==="light")await page.addInitScript(()=>{Math.random=()=>0.02});
      await page.goto("/downloads");
      const frame=spirit(page);
      await expect(frame.locator("[data-season]")).toHaveAttribute("data-season",season);
      await expect(page.locator("html")).toHaveAttribute("data-palette",palette);
      await expect.poll(()=>page.locator("html").evaluate(el=>el.classList.contains("light-theme"))).toBe(mode==="light");
      const pose=await frame.getAttribute("data-pose");
      expect(await frame.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0);
      if(season==="snow" && mode==="light"){
        await expect(frame).toHaveAttribute("data-pose","firefly");
        await expect(frame.locator(".glimmer")).toBeVisible();
        await expect(frame.locator(".drift")).toBeHidden();
      }
      await page.screenshot({path:info.outputPath(season+"-"+mode+".png")});
      await page.clock.setFixedTime(new Date(2026,3*i+3,15,12));
      await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
      await expect(frame).toHaveAttribute("data-pose",pose!);
      await expect(frame.locator("[data-season]")).toHaveAttribute("data-season",season);
      await nav(page,"library").click();
      await expect(page.locator(".yomi-library-header")).toBeVisible();
      await nav(page,"downloads").click();
      await expect(frame.locator("[data-season]")).not.toHaveAttribute("data-season",season);
    });
  }
}

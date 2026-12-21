import {test, expect} from "@playwright/test";
import {desktopPreview} from "./fixtures/desktopPreview";
import {translations} from "../../src/locales/translations";
import english from "../../src/locales/preferences/preferences-en";

for(const language of Object.keys(translations))for(const desktop of [false,true]){
  test("preference labels, search and preset keyboard flow · "+language+" · "+(desktop?"Desktop":"Web"),async({page},info)=>{
    const p:typeof english=(await import("../../src/locales/preferences/preferences-"+language)).default;
    if(desktop)await desktopPreview(page,1024,768,"dark",language);
    else await page.setViewportSize({width:1280,height:800});
    await page.addInitScript(({language,desktop})=>{
      localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
        language,mockMode:true,serverBaseUrl:"http://127.0.0.1:4567",activeProfileId:"default",connectionStatus:"connected",
        readerMode:"RTL",fitMode:"FIT_SCREEN",pageSpread:"DOUBLE_COVER",reducedMotion:true,
        themeMode:desktop?"dark":"light",colorPalette:desktop?"ember":"forest",
      }}));
    },{language,desktop});
    const loads:string[]=[];
    page.on("request",r=>{if(/preferences-[a-z]{2}-/.test(r.url()))loads.push(r.url())});
    await page.goto("/library");
    await expect(page.locator(".yomi-book").first()).toBeVisible();
    expect(loads).toEqual([]);
    await page.goto("/settings/reader");
    const scaling=page.getByRole("combobox",{name:p.scaling,exact:true});
    await expect(scaling).toBeVisible();
    const search=page.locator('input[role="combobox"]');
    await search.fill(p.background);
    await page.getByRole("option").filter({hasText:p.background}).first().click();
    await expect(page.locator("#read-background")).toBeFocused();
    const add=page.getByRole("button",{name:p.saveLayout,exact:true});
    await add.press("Enter");
    const edit=page.getByRole("textbox",{name:p.presetName,exact:true});
    await expect(edit).toBeFocused();
    const title="ليل · 2026";
    await edit.fill(title);
    await edit.press("Escape");
    await expect(add).toBeFocused();
    await add.press("Enter");
    await expect(edit).toHaveValue(title);
    await edit.press("Enter");
    await expect(add).toBeFocused();
    const presets=page.locator('[aria-labelledby="reader-presets-title"]');
    await expect(presets.getByText(title,{exact:true})).toHaveCSS("direction","rtl");
    await expect(presets).not.toContainText(/FIT_SCREEN|DOUBLE_COVER/);
    await expect(presets.getByRole("button",{name:p.apply+" "+title,exact:true})).toBeVisible();
    if(["de","ja","ru"].includes(language))await page.screenshot({path:info.outputPath("preset-"+language+".png")});
    await search.fill(p.preload);
    await page.getByRole("option").filter({hasText:p.preload}).first().click();
    await expect(page.locator("#storage-preload-pages")).toBeFocused();
    await expect(page.getByRole("combobox",{name:p.target,exact:true})).toBeVisible();
    await expect(page.getByRole("checkbox",{name:p.protect,exact:true})).toBeChecked();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    if(["de","ja","ru"].includes(language))await page.screenshot({path:info.outputPath("downloads-"+language+".png")});
    if(language!=="en"){
      expect(loads).toHaveLength(1);
      expect(loads[0]).toContain("preferences-"+language+"-");
    }
  });
}

test("Quick Open finds the same localized controls and English aliases",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({
    version:0,state:{mockMode:true,language:"de",reducedMotion:true},
  })));
  await page.goto("/library");
  const launch=page.getByRole("button",{name:"Quick Open",exact:true});
  for(const [query,label,id] of [["Lesehintergrund","Lesehintergrund","read-background"],["smart fit","Seitenskalierung","reader-page-scaling"],["Seiten vorladen","Seiten vorladen","storage-preload-pages"]]){
    await launch.click();
    const field=page.getByRole("combobox",{name:"Quick Open"});
    await expect(field).toHaveAttribute("placeholder","Bücher, Bereiche, Einstellungen…");
    await field.fill(query);
    await page.getByRole("option").filter({hasText:label}).first().click();
    await expect(page.locator("#"+id)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(launch).toBeFocused();
  }
});

test("an unavailable translation leaves preferences usable and values unchanged",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({
    version:0,state:{mockMode:true,language:"fr",readerMode:"RTL",fitMode:"FIT_HEIGHT"},
  })));
  let dropped=0;
  await page.route("**/preferences-fr-*.js",route=>{dropped++;return route.abort()});
  await page.goto("/settings/reader");
  await expect.poll(()=>dropped).toBeGreaterThan(0);
  const scale=page.locator("#reader-page-scaling");
  await expect(scale).toHaveAccessibleName("Page scaling");
  await expect(scale).toHaveAttribute("data-value","FIT_HEIGHT");
  await expect(page.locator("#reader-reading-mode")).toHaveAttribute("data-value","RTL");
  await scale.press("Enter");
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(scale).toBeFocused();
});

test("a late preference translation keeps the keyboard on the selected control",async({page})=>{
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve});
  await page.route("**/preferences-de-*.js",async route=>{
    await hold;
    await route.continue();
  });
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({
    version:0,state:{mockMode:true,language:"de",reducedMotion:true},
  })));
  await page.goto("/settings/appearance",{waitUntil:"domcontentloaded"});
  const search=page.getByRole("combobox",{name:"Einstellungen durchsuchen"});
  const gap=page.getByRole("option",{name:/Abstand zwischen Seiten/});
  try{
    await search.fill("seiten");
    await expect(gap).toBeVisible();
    await search.press("ArrowDown");
    await expect(gap).toHaveAttribute("aria-selected","true");
  }finally{release()}
  await expect(page.getByRole("option",{name:/Seitenskalierung/})).toBeVisible();
  await expect(gap).toHaveAttribute("aria-selected","true");
  await search.press("Enter");
  await expect(page.locator("#reader-long-strip-gap")).toBeFocused();
});

test("warm Settings returns to the Quick Open launcher across repeated searches",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({
    version:0,state:{mockMode:true,language:"de",reducedMotion:true},
  })));
  await page.goto("/library");
  const launch=page.getByRole("button",{name:"Quick Open",exact:true});
  for (let i=0;i<3;i++){
    await launch.press("Enter");
    const field=page.getByRole("combobox",{name:"Quick Open"});
    await expect(field).toHaveAttribute("placeholder","Bücher, Bereiche, Einstellungen…");
    await field.fill("smart fit");
    await page.getByRole("option").filter({hasText:"Seitenskalierung"}).first().click();
    await expect(page.locator("#reader-page-scaling")).toBeFocused();
    if(i===2) {
      await page.evaluate(()=>{
        const observer=new MutationObserver(()=>{
          if(document.querySelector(".yomi-settings-window"))return;
          observer.disconnect();
          document.querySelector<HTMLInputElement>(".yomi-library-header input")!.focus();
        });
        observer.observe(document.body,{childList:true,subtree:true});
      });
    }
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/library$/);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await expect(i===2?page.locator(".yomi-library-header input"):launch).toBeFocused();
  }
});

for (const language of Object.keys(translations)) for (const desktop of [false, true]) {
  test("Appearance labels, calendar and search follow " + language + (desktop ? " desktop" : " web"), async ({page}, info) => {
    const labels: typeof english = (await import("../../src/locales/preferences/preferences-"+language)).default;
    if (desktop) await desktopPreview(page, 1024, 768, "light", language);
    else {
      await page.setViewportSize({width: 1024, height: 768});
      await page.addInitScript(language => localStorage.setItem("yomikura-settings",JSON.stringify({
        version:0,state:{language,mockMode:true,themeMode:"dark",reducedMotion:true}
      })),language);
    }
    await page.goto("/settings/appearance");
    await expect(page.getByRole("heading",{name:labels.themeTitle,exact:true})).toBeVisible();
    const spirit=page.getByRole("checkbox",{name:labels.spiritToggle,exact:true});
    await expect(spirit).toHaveAccessibleDescription(labels.spiritHint);
    await expect(page.locator("#appearance-black")).toHaveAccessibleDescription(labels.blackHint);
    const description=page.locator(".prefs-scene p");
    const original=await description.innerText();
    await page.getByRole("button",{name:"Moonstone",exact:true}).press("Enter");
    await expect(description).not.toHaveText(original);
    if(language!=="en") await expect(description).not.toContainText("Evening ink");
    const search=page.locator('input[role="combobox"]');
    await search.fill(labels.dateFormat);
    await page.getByRole("option").filter({hasText:labels.dateFormat}).first().click();
    const date=page.getByRole("combobox",{name:labels.dateFormat,exact:true});
    await expect(date).toBeFocused();
    await date.press("Enter");
    const iso=page.getByRole("option",{name:labels.dateIso,exact:true});
    await expect(iso).toBeVisible();
    await expect(page.getByRole("option",{name:labels.dateLong,exact:true})).toBeVisible();
    await expect(page.getByRole("option",{name:labels.dateDevice,exact:true})).toBeVisible();
    await iso.press("Enter");
    await expect(date).toHaveAttribute("data-value","iso");
    await expect(date).toBeFocused();
    const density=page.locator(".yomi-density-options");
    if (language!=="en") await expect(density).not.toContainText("Spacious");
    await expect(page.getByRole("checkbox",{name:labels.atmosphere,exact:true})).toBeVisible();
    expect(await page.locator(".yomi-appearance").evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
    if(["de","ru","ja"].includes(language)) await page.screenshot({path:info.outputPath("appearance.png")});
  });
}

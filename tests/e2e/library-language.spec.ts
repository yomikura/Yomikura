import {expect,test} from "@playwright/test";
import {desktopPreview} from "./fixtures/desktopPreview";
import {mockSdk} from "../../src/api/graphql/mockSdk";
import {readFileSync} from "node:fs";
import {translations} from "../../src/locales/translations";

const title="٤٢ · رحلة القمر (Moon) 12";
for(const desktop of [false,true]) for (const language of Object.keys(translations)){
  test("library keyboard and mixed scripts · "+language+" · "+(desktop?"desktop":"web"),async({page},info)=>{

    // Read the expected strings as data. Browser packs also import JSON
    // through Vite, which the test process does not load.
    const file=readFileSync("src/locales/reading-"+language+".ts","utf8");
    const t=(key:string)=>{
      const match=file.match(new RegExp("^  "+key+': "([^"]+)"',"m"));
      if(!match && language==="en" && key==="filters")return "Filters";
      if(!match)throw Error(language+" "+key);
      return match[1];
    };
    if(desktop)await desktopPreview(page,1024,768,"dark",language);
    else await page.setViewportSize({width:1280,height:800});
    await page.addInitScript(({language,desktop})=>{
      const serverBaseUrl="http://127.0.0.1:45679";
      localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
        language,serverBaseUrl,mockMode:false,activeProfileId:"default",connectionStatus:"connected",
        colorPalette:desktop?"ember":"forest",themeMode:desktop?"dark":"light",reducedMotion:true,
      }}));
    },{language,desktop});
    await page.route("**/api/graphql", async route=>{
      const {operationName:name,variables}=route.request().postDataJSON();
      const method=(mockSdk as any)[name];
      const data=name==="GetLibrary"?{mangas:{pageInfo:{hasNextPage:false,endCursor:null},nodes:
        [title,"海辺の街","Aster"].map((title,i)=>({id:i+1,title,unreadCount:i?0:1250,
          categories:{nodes:[{id:1}]},chapters:{totalCount:1250},sourceId:"27",downloadCount:0}))}}:
        name==="GetCategories"?{categories:{nodes:[{id:1,name:"ليلة · 12",order:1}]}}:
        name==="GetHistory"?{chapters:{nodes:[],pageInfo:{hasNextPage:false,endCursor:null}}}:
        method?await method(variables??{}):{__typename:"Query"};
      await route.fulfill({json:{data}});
    });
    await page.goto("/library");
    const btn=(key:string)=>page.getByRole("button",{name:t(key),exact:true});
    const heading=page.getByRole("heading",{name:title,exact:true});
    await expect(heading).toHaveCSS("direction","rtl");
    await expect(page.locator(".yomi-unread-badge")).toHaveText((1250).toLocaleString(language));
    const picker=page.getByRole("combobox",{name:t("lib_collection"),exact:true});
    await picker.press("ArrowDown");
    const field=page.getByRole("searchbox",{name:t("lib_find"),exact:true});
    await expect(field).toBeFocused();
    await field.fill("ليلة");
    await expect(field).toHaveCSS("direction","rtl");
    await field.dispatchEvent("keydown",{key:"Enter",isComposing:true});
    await expect(field).toBeFocused();
    await field.press("Enter");
    await expect(picker).toBeFocused();
    await expect(picker).toHaveAccessibleDescription("ليلة · 12");
    await btn("filters").press("Enter");
    const filter=page.getByRole("button",{name:t("lib_read")+": "+t("unread"),exact:true});
    await filter.press("Enter");
    await expect(filter).toHaveAttribute("aria-pressed","true");
    const panel=page.locator(".yomi-toolbar-filter-panel");
    expect(await panel.locator(".yomi-toolbar-segment button").evaluateAll(buttons=>
      buttons.filter(button=>button.scrollWidth>button.clientWidth+1).map(b=>b.textContent))).toEqual([]);
    expect(await panel.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
    if(language==="ru"){
      const word=await filter.evaluate(button=>{
        const range=document.createRange();
        range.selectNodeContents(button);
        return range.getClientRects().length;
      });
      expect(word).toBe(1);
    }
    if(["de","ja","ru"].includes(language))await page.screenshot({path:info.outputPath("library-"+language+".png")});
    await filter.press("Escape");
    await expect(btn("filters")).toBeFocused();
    const remove=page.getByRole("group",{name:t("lib_active")}).getByRole("button");
    await remove.press("Enter");
    await expect(btn("filters")).toBeFocused();
    await expect(page.locator(".yomi-book")).toHaveCount(3);
    await btn("lib_display").press("Enter");
    await btn("lib_list").press("Enter");
    await page.keyboard.press("Escape");
    await expect(page.getByText(title,{exact:true})).toHaveCSS("direction","rtl");
    await btn("lib_actions").press("Enter");
    await btn("lib_select").press("Enter");
    await expect(btn("lib_cancel")).toBeFocused();
    await btn("lib_cancel").press("Enter");
    await expect(btn("lib_actions")).toBeFocused();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  });
}

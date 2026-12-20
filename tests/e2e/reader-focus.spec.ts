import {expect, test} from "@playwright/test";
import {desktopPreview} from "./fixtures/desktopPreview";

for(const desktop of [false,true]){
  test("controls shortcut is reversible and respects focus and repeat on "+(desktop?"Desktop preview":"Web"),async({page},info)=>{
    if(desktop)await desktopPreview(page,1024,768,"light");
    else await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      mockMode:true,themeMode:"dark",readerMode:"LTR",experience:{reader:{keyboardScope:"focused"}},
    }})));
    await page.goto("/reader/20001");
    const surface=page.getByRole("region",{name:"Reading surface"});
    const trigger=page.getByRole("button",{name:"Reader shortcuts",exact:true});
    const overlay=page.locator(".yomi-reader-chrome");
    await trigger.press("h");
    await expect(trigger).toBeVisible();
    await surface.focus();
    await page.keyboard.down("h");
    await page.keyboard.down("h");
    await page.keyboard.up("h");
    await expect(overlay).toHaveAttribute("aria-hidden","true");
    await expect(surface).toBeFocused();
    await expect(trigger).toHaveCount(0);
    await surface.press("h");
    await expect(trigger).toBeVisible();
    await surface.press("h");
    await expect(overlay).toHaveAttribute("aria-hidden","true");
    await surface.press("Escape");
    await expect(trigger).toBeVisible();
    await expect(page).toHaveURL(/reader\/20001$/);
    await trigger.click();
    const sheet=page.getByRole("dialog",{name:"Reader shortcuts"});
    await expect(sheet.locator("dt").filter({hasText:"Toggle controls"}).locator("..").locator("dd")).toHaveText("H");
    await page.keyboard.press("h");
    await expect(sheet).toBeVisible();
    await page.screenshot({path:info.outputPath("shortcuts.png")});
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(trigger).toBeVisible();
  });
}

test("an existing H binding wins and controls can be reassigned after a reload",async({page})=>{
  await page.addInitScript(()=>{
    if(!localStorage.getItem("yomikura-settings"))localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      mockMode:true,readerMode:"LTR",customKeybinds:{nextPage:["h"]},
    }}));
  });
  await page.goto("/settings/reader");
  const record=page.getByRole("button",{name:"Record for Toggle controls",exact:true});
  await record.click();
  await record.press("h");
  await expect(page.getByText("H is already assigned to Next page.")).toBeVisible();
  await record.press("v");
  await expect(page.getByText("V assigned to Toggle controls.")).toBeVisible();
  await page.goto("/reader/20001");
  const surface=page.getByRole("region",{name:"Reading surface"});
  await surface.press("h");
  await expect(page.locator('[data-reader-page-previews="2"]')).toBeAttached();
  await expect(page.getByRole("button",{name:"Reader shortcuts",exact:true})).toBeVisible();
  await surface.press("v");
  await expect(page.locator(".yomi-reader-chrome")).toHaveAttribute("aria-hidden","true");
  await expect(page).toHaveURL(/reader\/20001$/);
});

for(const [language,action] of Object.entries({
  fr:"Afficher ou masquer les commandes",de:"Bedienelemente ein- oder ausblenden",es:"Mostrar u ocultar controles",
  it:"Mostra o nascondi i comandi",pt:"Mostrar ou ocultar controles",ru:"Показать или скрыть элементы управления",
  zh:"显示或隐藏控件",ko:"조작 버튼 표시 전환",ja:"操作ボタンの表示を切り替える",
})){
  test("keyboard guide fits a tablet in "+language,async({page},info)=>{
    await page.setViewportSize({width:1024,height:768});
    await page.emulateMedia({reducedMotion:"reduce"});
    await page.addInitScript(language=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      language,mockMode:true,themeMode:"light",colorPalette:"sakura",readerMode:"RTL",
    }})),language);
    await page.goto("/reader/20002");
    await page.locator(".yomi-reader-header-tools button:has(.lucide-keyboard)").click();
    const sheet=page.getByRole("dialog");
    await expect(sheet.getByText(action,{exact:true})).toBeVisible();
    await expect(sheet).not.toContainText("Page actions");
    expect(await sheet.evaluate(el=>[el,...el.querySelectorAll("dl,dt,dd,kbd")].every(n=>n.scrollWidth<=n.clientWidth+1))).toBe(true);
    await expect(sheet).toHaveCSS("animation-name","none");
    if(language==="ru")await page.screenshot({path:info.outputPath("shortcuts-ru.png")});
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  });
}

test("the shortcut guide keeps chapter keys together and follows RTL page direction",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
    mockMode:true,readerMode:"RTL",themeMode:"dark",colorPalette:"ember",
  }})));
  await page.goto("/reader/20001");
  const surface=page.getByRole("region",{name:"Reading surface"});
  await surface.press("?");
  const sheet=page.getByRole("dialog",{name:"Reader shortcuts"});
  const row=(label:string)=>sheet.getByText(label,{exact:true}).locator("..");
  await expect(row("Next page")).toContainText("Left arrow");
  await expect(row("Previous page")).toContainText("Right arrow");
  const pos=async(label:string)=>(await row(label).boundingBox())!.x;
  expect(await pos("Previous chapter")).toBe(await pos("Next chapter"));
  expect(await pos("Toggle controls")).toBe(await pos("Show controls or exit"));
  await page.keyboard.press("Escape");
  await expect(surface).toBeFocused();
});

test("keyboard help also opens from Library at zoomed width and respects forced colors",async({page})=>{
  await page.emulateMedia({forcedColors:"active",reducedMotion:"reduce"});
  await page.setViewportSize({width:720,height:620});
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true}})));
  await page.goto("/library");
  await expect(page.locator(".yomi-library-header")).toBeVisible();
  await page.keyboard.press("?");
  const sheet=page.getByRole("dialog",{name:"Reader shortcuts"});
  await expect(sheet.getByText("Toggle controls",{exact:true})).toBeAttached();
  expect(await sheet.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/library$/);
});

for(const desktop of [false,true])test("automatic hiding follows reading input and protects focused controls · Desktop "+desktop,async({page})=>{
  if(desktop)await desktopPreview(page,1024,768,"dark");
  else await page.setViewportSize({width:1280,height:800});
  await page.addInitScript(()=>{
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      mockMode:true,readerMode:"WEBTOON",reducedMotion:true,
      experience:{reader:{hideControlsOnScroll:"high"}},
    }}));
  });
  await page.goto("/reader/20001");
  await expect(page.locator('[id^="reader-page-"] img').first()).toBeVisible();
  const chrome=page.locator(".yomi-reader-chrome");
  const surface=page.getByRole("region",{name:"Reading surface",exact:true});
  const tools=page.getByRole("button",{name:"Page actions",exact:true});
  const scroll=async()=>{
    const y=await page.evaluate(()=>window.scrollY);
    await page.mouse.move(480,340);
    await page.mouse.wheel(0,180);
    await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeGreaterThan(y+24);
  };
  // Layout, resume and keyboard focus shifts must not count as a reader gesture.
  await page.evaluate(async()=>{
    window.scrollBy(0,80);
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  });
  await expect(tools).toBeVisible();
  await tools.press("Enter");
  const action=page.getByRole("menuitem").first();
  await expect(action).toBeFocused();
  await scroll();
  await expect(action).toBeFocused();
  await action.press("Escape");
  await expect(tools).toBeFocused();
  await surface.focus();
  await scroll();
  await expect(chrome).toHaveAttribute("aria-hidden","true");
  await surface.press("Escape");
  await expect(tools).toBeVisible();
  await expect(page).toHaveURL(/reader\/20001$/);
});

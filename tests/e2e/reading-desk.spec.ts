import {expect, test, type Page} from "@playwright/test";
import {expectReaderPage, goToReaderPage} from "../../scripts/fixtures/reader-controls.mjs";
import {desktopPreview} from "./fixtures/desktopPreview";

const trigger=(page:Page)=>page.getByRole("button",{name:"Reading desk",exact:true});
const panel=(page:Page)=>page.getByRole("dialog",{name:"Reading desk"});
async function enter(page:Page,id:number){
  await page.goto("/reader/"+id);
  await expectReaderPage(page,1);
  await expect(page.locator('[id^="reader-page-"]').getByRole("img",{name:"Page 1",exact:true}).first()).toBeVisible();
}
async function storage(page:Page){
  return page.evaluate(()=>new Promise<unknown[]>((resolve,reject)=>{
    const request=indexedDB.open("yomikura-reading-desk");
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result;
      const get=db.transaction("books").objectStore("books").getAll();
      get.onsuccess=()=>{resolve(get.result);db.close()};
      get.onerror=()=>reject(get.error);
    };
  }));
}

for(const desktop of [false,true]){
  test("reading desk switches books and restores a deliberate session on "+(desktop?"Desktop preview":"Web"),async({page},info)=>{
    if(desktop)await desktopPreview(page,1024,768,"light");
    else {
      await page.setViewportSize({width:1440,height:900});
      await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
        mockMode:true,themeMode:"dark",colorPalette:"moonstone",readerMode:"LTR",pageTransition:"none",
      }})));
    }
    const dialog=panel(page);
    await enter(page,20001);
    await goToReaderPage(page,2);
    await expectReaderPage(page,2);
    await trigger(page).click();
    await dialog.getByRole("button",{name:/Keep open.*Paper Garden/}).click();
    await expect(dialog.getByRole("button",{name:/Paper Garden.*Page 2/})).toBeVisible();
    await expect(dialog.getByRole("button",{name:/Close book.*Paper Garden/})).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(trigger(page)).toBeFocused();
    await enter(page,20002);
    await trigger(page).click();
    await dialog.getByRole("button",{name:/Keep open.*Courier/}).click();
    await expect(dialog.getByText("Open books · 2")).toBeVisible();
    await dialog.getByRole("button",{name:/Paper Garden.*Page 2/}).click();
    await expect(page).toHaveURL(/reader\/20001$/);
    await expectReaderPage(page,2);
    await trigger(page).click();
    await dialog.getByRole("button",{name:/Courier.*Page 1/}).click();
    await expect(page).toHaveURL(/reader\/20002$/);
    await expectReaderPage(page,1);
    await page.goto("/library");
    await page.reload();
    await trigger(page).press("Enter");
    await expect(dialog.getByText("Open books · 2")).toBeVisible();
    await dialog.getByRole("button",{name:/Close book.*Courier/}).click();
    await expect(dialog.getByText("Recently closed",{exact:true})).toBeVisible();
    await expect(dialog.getByRole("button",{name:/Reopen.*Courier/})).toBeFocused();
    expect(await storage(page)).toEqual([{open:[10001],closed:[10002]}]);
    await page.screenshot({path:info.outputPath("desk.png")});
    await page.reload();
    await trigger(page).click();
    await dialog.getByRole("button",{name:/Reopen.*Courier/}).click();
    await expect(dialog.getByText("Open books · 2")).toBeVisible();
    await dialog.getByRole("button",{name:/Close book.*Paper Garden/}).click();
    await dialog.getByRole("button",{name:"Clear recently closed"}).click();
    await expect(dialog.getByRole("button",{name:/Keep open.*Paper Garden/})).toBeVisible();
    expect(await storage(page)).toEqual([{open:[10002],closed:[]}]);
    await page.keyboard.press("Escape");
    await expect(trigger(page)).toBeFocused();
  });
}

async function start(page:Page){
  await page.addInitScript(()=>{
    if(!localStorage.getItem("yomikura-settings"))localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      mockMode:true,readerMode:"LTR",pageTransition:"none",
    }}));
  });
  await enter(page,20001);
  await trigger(page).click();
  await panel(page).getByRole("button",{name:/Keep open.*Paper Garden/}).click();
  await expect(panel(page).getByText("Open books · 1")).toBeVisible();
  await page.goto("/library");
  await trigger(page).click();
  await expect(panel(page).getByText("Open books · 1")).toBeVisible();
}

test("reading desk hides removed books across windows even while a read is blocked",async({page,context})=>{
  await start(page);
  const history=await context.newPage();
  await history.goto("/history");
  const remove=history.getByRole("button",{name:/Remove .*Paper Garden from history/});
  await expect(remove).toBeVisible();
  await page.evaluate(()=>{
    const get=IDBObjectStore.prototype.get;
    let blocked=true;
    IDBObjectStore.prototype.get=function(key){
      if(!blocked || this.name!=="heads")return get.call(this,key);
      blocked=false;
      const req=get.call(this,key);
      const delayed={result:undefined,onsuccess:null as null|(()=>void)};
      req.onsuccess=()=>{
        delayed.result=req.result;
        window.addEventListener("finish-lookup",()=>delayed.onsuccess?.(),{once:true});
      };
      return delayed as unknown as IDBRequest;
    };
  });
  await panel(page).getByRole("button",{name:/Paper Garden.*Page/}).click();
  await expect(panel(page).getByRole("status")).toBeVisible();
  await remove.click();
  await history.getByRole("button",{name:"Remove",exact:true}).click();
  await expect(remove).toHaveCount(0);
  await expect(panel(page).getByText("Read a chapter to start your desk.")).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new Event("finish-lookup")));
  await expect(panel(page).getByRole("status")).toHaveCount(0);
  await expect(panel(page)).not.toContainText("Paper Garden");
  await expect(page).toHaveURL(/library$/);
});

test("reading desk clears stale rows while privacy checks fail and can retry",async({page})=>{
  await start(page);
  await page.evaluate(()=>{
    const get=IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll=function(...args){
      if(this.name==="reading-history")throw Error("unavailable");
      return get.apply(this,args);
    };
    window.addEventListener("restore",()=>IDBObjectStore.prototype.getAll=get,{once:true});
    window.dispatchEvent(new Event("focus"));
  });
  await expect(panel(page).getByRole("alert")).toBeVisible();
  await expect(panel(page)).not.toContainText("Paper Garden");
  await page.evaluate(()=>window.dispatchEvent(new Event("restore")));
  await panel(page).getByRole("button",{name:"Retry",exact:true}).click();
  await expect(panel(page).getByText("Open books · 1")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("switch",{name:"Incognito reading"}).click();
  await expect(trigger(page)).toHaveCount(0);
  await page.goto("/reader/20001");
  await expectReaderPage(page,1);
  await expect(trigger(page)).toHaveCount(0);
});

test("reading desk keeps profile lists separate and stays unavailable under the privacy curtain",async({page})=>{
  await start(page);
  for(const [profile,curtain] of [["other",false],["default",true],["default",false]] as const){
    await page.evaluate(([profile,curtain])=>{
      const prefs=JSON.parse(localStorage.getItem("yomikura-settings")!);
      prefs.state.activeProfileId=profile;
      prefs.state.experience={...prefs.state.experience,privacyCurtain:curtain};
      localStorage.setItem("yomikura-settings",JSON.stringify(prefs));
    },[profile,curtain]);
    await page.reload();
    await expect(page.locator(".yomi-library-header")).toBeVisible();
    if(curtain){await expect(trigger(page)).toHaveCount(0);continue}
    await trigger(page).click();
    await expect(panel(page).getByText("Open books · "+(profile==="other"?0:1))).toBeVisible();
  }
});

test("reading desk reconciles two open windows without stealing focus or replaying a close",async({page,context})=>{
  await start(page);
  const other=await context.newPage();
  await other.goto("/library");
  await trigger(other).click();
  await panel(other).getByRole("button",{name:/Close book.*Paper Garden/}).click();
  await expect(panel(page).getByRole("button",{name:/Reopen.*Paper Garden/})).toBeVisible();
  await panel(page).getByRole("button",{name:/Reopen.*Paper Garden/}).press("Enter");
  await expect(panel(page).getByRole("button",{name:/Close book.*Paper Garden/})).toBeFocused();
  await expect(panel(other).getByText("Open books · 1")).toBeVisible();
  expect(await storage(other)).toEqual([{open:[10001],closed:[]}]);
});

// Create other local history rows from a real recorded reading. No remote
// catalogue or image requests are needed to browse a session.
for(const [language,title] of Object.entries({"en":"Reading desk","fr":"Bureau de lecture","de":"Lesetisch","es":"Mesa de lectura","pt":"Mesa de leitura","it":"Scrivania di lettura","ru":"Стол для чтения","ja":"読書デスク","ko":"독서 책상","zh":"阅读书桌"})){
  test("reading desk handles long history at tablet width in "+language,async({page},info)=>{
    await page.setViewportSize({width:1024,height:768});
    await page.emulateMedia({reducedMotion:"reduce",forcedColors:language==="it"?"active":"none"});
    await start(page);
    await page.evaluate(async language=>{
      await new Promise<void>((resolve,reject)=>{
        const request=indexedDB.open("yomikura-progress");
        request.onsuccess=()=>{
          const db=request.result;
          const tx=db.transaction("heads","readwrite");
          const heads=tx.objectStore("heads");
          const read=heads.getAll();
          read.onsuccess=()=>{
            const seed=read.result.find(h=>h.chapter.chapterId===20001);
            for(let i=0;i<25;i++){
              const id=50000+i;
              const name=["伯爵の図書館","ليلة في المكتبة","Die verschwundene Bibliothek am anderen Ende der Welt","The night train"][i%4]+" · "+id;
              heads.put({...seed,entityKey:JSON.stringify([seed.backend.key,id]),activityAt:Date.now()-i*1000,
                chapter:{...seed.chapter,mangaId:id,chapterId:id,mangaTitle:"[Demo] "+name}});
            }
          };
          tx.oncomplete=()=>{db.close();resolve()};
          tx.onabort=()=>reject(tx.error);
        };
      });
      const prefs=JSON.parse(localStorage.getItem("yomikura-settings")!);
      Object.assign(prefs.state,{language,themeMode:"light",colorPalette:"sakura"});
      localStorage.setItem("yomikura-settings",JSON.stringify(prefs));
    },language);
    await page.reload();
    await page.getByRole("button",{name:title,exact:true}).click();
    const dialog=page.getByRole("dialog",{name:title});
    const search=dialog.getByRole("searchbox");
    await expect(search).toBeVisible();
    await expect(dialog.locator(".desk-book")).toHaveCount(13);
    await expect(dialog).toHaveCSS("animation-name","none");
    expect(await dialog.evaluate(d=>[d,...d.querySelectorAll("section,li,button")].every(e=>e.scrollWidth<=e.clientWidth+1))).toBe(true);
    if(language==="de")await page.screenshot({path:info.outputPath("desk-history.png")});
    await search.fill("50024");
    await search.press("Escape");
    await expect(search).toHaveValue("");
    await expect(dialog).toBeVisible();
    await search.fill("50024");
    await expect(dialog.locator(".desk-book")).toHaveCount(2);
    await search.press("Tab");
    await expect(dialog.locator(".desk-book").last()).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(dialog.locator("section").first()).toContainText("50024");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button",{name:title,exact:true})).toBeFocused();
  });
}

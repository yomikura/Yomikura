import {expect,test,type Page} from "@playwright/test";
import {mockSdk} from "../../src/api/graphql/mockSdk";
import {desktopPreview} from "./fixtures/desktopPreview";

const backend="http://127.0.0.1:4567";
const marker="11111111-1111-4111-8111-111111111111";
const nav=(page:Page,name:string)=>page.locator(`[data-nav-destination="${name}"]:visible`).first();
const shelf=(page:Page,name:string)=>page.getByRole("group",{name:"Library views"}).getByRole("button",{name,exact:true});
async function library(page:Page,desktop=false){
  if(desktop)await desktopPreview(page,1024,768,"light");
  else await page.setViewportSize({width:1440,height:900});
  const books=Array.from({length:108},(_,i)=>({id:10001+i,title:"Shelf title "+String(i+1).padStart(3,"0"),unreadCount:i%4,
    thumbnailUrl:null,downloadCount:0,sourceId:"1",status:"ONGOING",lastReadChapter:null,
    categories:{nodes:[{id:i<80?1:2}]},chapters:{totalCount:4}}));
  let removed=false;
  await page.addInitScript(({backend,marker})=>{
    if(!localStorage.getItem("yomikura-library-sessions-v1"))localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({[backend]:{marker}}));
    const key="yomikura-settings";
    const prefs=JSON.parse(localStorage.getItem(key)??'{"version":0,"state":{}}');
    Object.assign(prefs.state,{mockMode:false,activeProfileId:prefs.state.activeProfileId??"reading",serverBaseUrl:backend,connectionStatus:"connected"});
    localStorage.setItem(key,JSON.stringify(prefs));
  },{backend,marker});
  await page.route("**/api/graphql",async route=>{
    const {operationName:name,variables={}}=route.request().postDataJSON();
    let data:unknown;
    if(name==="YomikuraLibraryIdentity")data={metas:{nodes:[{key:"yomikura.library.identity.v1",value:marker}]}};
    else if(name==="GetCategories")data={categories:{nodes:[{id:0,name:"Default",order:0},...removed?[]:[{id:1,name:"Weekend",order:1}],{id:2,name:"Evening",order:2}]}};
    else if(name==="GetLibrary")data={mangas:{nodes:books,pageInfo:{hasNextPage:false,endCursor:null}}};
    else {
      const method=(mockSdk as unknown as Record<string,(input:unknown)=>Promise<unknown>>)[name];
      data=method?await method(variables):{__typename:"Query"};
    }
    await route.fulfill({json:{data}});
  });
  await page.goto("/library");
  await expect(shelf(page,"Plan to Read")).toBeAttached();
  return ()=>{removed=true};
}

for(const desktop of [false,true]){
  test("collection and scroll survive sidebar, shortcuts and history on "+(desktop?"Desktop preview":"Web"),async({page})=>{
    await library(page,desktop);
    const at=async(y:number)=>expect.poll(()=>page.evaluate(()=>Math.round(window.scrollY))).toBe(y);
    const scroll=async(y:number)=>{
      await page.evaluate(y=>window.scrollTo({top:y,behavior:"instant"}),y);
      await at(y);
    };
    await shelf(page,"Plan to Read").click();
    await scroll(740);
    // The centered strip can put Weekend outside the horizontal viewport.
    // Use the collection picker so the test driver never centers the rail
    // by scrolling the entire page before the selection.
    const departure=740;
    await page.getByRole("combobox",{name:"Collection",exact:true}).click();
    const weekend=page.getByRole("option",{name:"Weekend",exact:true});
    await expect(weekend).toBeVisible();
    await at(departure);
    await weekend.click();
    await expect(shelf(page,"Weekend")).toHaveAttribute("aria-pressed","true");
    await at(0);
    await scroll(490);
    await nav(page,"history").click();
    await expect(page).toHaveURL(/history$/);
    await nav(page,"library").click();
    await expect(shelf(page,"Weekend")).toHaveAttribute("aria-pressed","true");
    await at(490);
    await shelf(page,"Plan to Read").click();
    await at(departure);
    await page.keyboard.press("Alt+3");
    await expect(page).toHaveURL(/history$/);
    await page.keyboard.press("Alt+1");
    await expect(shelf(page,"Plan to Read")).toHaveAttribute("aria-pressed","true");
    await at(departure);
    await shelf(page,"Weekend").click();
    await at(490);
    await page.goBack();
    await expect(page).toHaveURL(/history$/);
    await page.goBack();
    await expect(shelf(page,"Plan to Read")).toHaveAttribute("aria-pressed","true");
    await at(departure);
    await page.goForward();
    await page.goForward();
    await expect(shelf(page,"Weekend")).toHaveAttribute("aria-pressed","true");
    await at(490);
  });
}
test("independent destination tabs survive switching via sidebar and Alt shortcuts",async({page})=>{
  await library(page);
  await nav(page,"downloads").click();
  const storage=page.locator(".dq-tabs").getByRole("button",{name:"Storage"});
  await storage.click();
  await nav(page,"discover").click();
  await page.getByRole("link",{name:"Add sources"}).click();
  await page.getByRole("button",{name:/^Installed \(/}).click();
  await nav(page,"updates").click();
  await page.getByRole("switch",{name:/Unseen/}).check();
  await nav(page,"library").click();
  await page.keyboard.press("Alt+5");
  await expect(storage).toHaveAttribute("aria-pressed","true");
  await nav(page,"discover").click();
  await expect(page.getByRole("button",{name:/^Installed \(/})).toHaveAttribute("aria-pressed","true");
  await page.keyboard.press("Alt+2");
  await expect(page.getByRole("switch",{name:/Unseen/})).toBeChecked();
});

test("collection restart opt-in, deletion fallback and layout are scoped to the active profile",async({page})=>{
  const remove=await library(page);
  const display=page.getByRole("button",{name:"Display",exact:true});
  const weekend=shelf(page,"Weekend");
  await weekend.click();
  await page.reload();
  await expect(shelf(page,"All")).toHaveAttribute("aria-pressed","true");
  await weekend.click();
  await display.click();
  await page.getByRole("checkbox",{name:"Remember last selected collection"}).check();
  await page.getByRole("button",{name:"List view"}).click();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(weekend).toHaveAttribute("aria-pressed","true");
  await display.click();
  await expect(page.getByRole("button",{name:"List view"})).toHaveAttribute("aria-pressed","true");
  await page.keyboard.press("Escape");
  const profile=async(id:string)=>{
    await page.evaluate(id=>{
      const saved=JSON.parse(localStorage.getItem("yomikura-settings")!);
      saved.state.activeProfileId=id;
      localStorage.setItem("yomikura-settings",JSON.stringify(saved));
    },id);
    await page.reload();
  };
  await profile("second");
  await expect(shelf(page,"All")).toHaveAttribute("aria-pressed","true");
  await display.click();
  await expect(page.getByRole("button",{name:"Grid view"})).toHaveAttribute("aria-pressed","true");
  await expect(page.getByRole("checkbox",{name:"Remember last selected collection"})).not.toBeChecked();
  await page.keyboard.press("Escape");
  await profile("reading");
  await expect(weekend).toHaveAttribute("aria-pressed","true");
  remove();
  await page.reload();
  await expect(weekend).toHaveCount(0);
  await expect(shelf(page,"All")).toHaveAttribute("aria-pressed","true");
});

test("Incognito cannot replay an earlier collection, save a selection or restore its private search",async({page})=>{
  await library(page);
  await shelf(page,"Weekend").click();
  await page.getByRole("button",{name:"Display",exact:true}).click();
  await page.getByRole("checkbox",{name:"Remember last selected collection"}).check();
  await page.keyboard.press("Escape");
  await page.getByRole("switch",{name:"Incognito reading"}).click();
  await expect(shelf(page,"All")).toHaveAttribute("aria-pressed","true");
  await shelf(page,"Evening").click();
  await page.locator(".yomi-library-header input").fill("Shelf title 09");
  await nav(page,"history").click();
  await nav(page,"library").click();
  await expect(shelf(page,"All")).toHaveAttribute("aria-pressed","true");
  await expect(page.locator(".yomi-library-header input")).toHaveValue("");
  await page.getByRole("button",{name:"Turn off Incognito"}).click();
  await expect(shelf(page,"Weekend")).toHaveAttribute("aria-pressed","true");
});

test("reading via Book Details returns to the filtered shelf after a chapter",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true}})));
  await page.goto("/library");
  await shelf(page,"Plan to Read").click();
  const search=page.locator(".yomi-library-header input");
  await search.fill("Paper");
  await page.locator("a.yomi-book").first().click();
  await page.locator('a[href="/reader/20001"]').first().click();
  await page.locator(".yomi-reader-back").click();
  await page.getByRole("link",{name:"Back to library",exact:true}).click();
  await expect(shelf(page,"Plan to Read")).toHaveAttribute("aria-pressed","true");
  await expect(search).toHaveValue("Paper");
});
test("filters, grouping, and layout follow navigation and restart keeps only preferences",async({page})=>{
  await library(page);
  await page.getByRole("button",{name:"Filters",exact:true}).click();
  await page.getByRole("button",{name:"Read status: Unread",exact:true}).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:"Sort descending",exact:true}).click();
  await page.getByRole("button",{name:"Display",exact:true}).click();
  await page.getByRole("combobox",{name:"Group tabs by"}).click();
  await page.getByRole("option",{name:"Publication status"}).click();
  await page.keyboard.press("Escape");
  await nav(page,"history").click();
  await nav(page,"library").click();
  await expect(page.getByRole("button",{name:"Sort ascending",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Display",exact:true}).click();
  await expect(page.getByRole("combobox",{name:"Group tabs by"})).toContainText("Publication status");
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:"Filters",exact:true}).click();
  await expect(page.getByRole("button",{name:"Read status: Unread",exact:true})).toHaveAttribute("aria-pressed","true");
});

for(const reload of [false,true])test("old source searches cannot run after a library replacement or Back, reload "+reload,async({page})=>{
  await library(page);
  const requests:string[]=[];
  page.on("request",request=>{
    if(request.url().endsWith("/api/graphql") && request.method()==="POST"){
      const body=request.postDataJSON();
      if(body.operationName==="FetchSourceManga")requests.push(JSON.stringify(body.variables));
    }
  });
  await page.goto("/browse/search?q=PrivateNeedle");
  await expect.poll(()=>requests.some(r=>r.includes("PrivateNeedle"))).toBe(true);
  await nav(page,"history").click();
  await expect(page).toHaveURL(/history$/);
  const before=requests.length;
  await page.evaluate(backend=>{
    const key="yomikura-library-sessions-v1";
    localStorage.setItem(key,JSON.stringify({[backend]:{marker:"22222222-2222-4222-8222-222222222222"}}));
    window.dispatchEvent(new StorageEvent("storage",{key}));
  },backend);
  await expect(page.locator(".yomi-history,.yomi-empty-state").first()).toBeVisible();
  if(reload)await page.reload();
  await page.goBack();
  await expect(page).toHaveURL(/browse\/sources$/);
  await expect(page.getByRole("searchbox",{name:"Search titles"})).toBeVisible();
  expect(requests.length).toBe(before);
});

for(const path of ["/browse/search","/Browse/Search","/brow%73e/search"])test("the mounted Discover search cannot cross library or privacy boundaries "+path,async({page})=>{
  await library(page);
  const requests:string[]=[];
  page.on("request",request=>{
    if(request.url().endsWith("/api/graphql") && request.method()==="POST"){
      const body=request.postDataJSON();
      if(body.operationName==="FetchSourceManga")requests.push(JSON.stringify(body.variables));
    }
  });
  await page.goto(path+"?q=SampleTerm");
  await expect.poll(()=>requests.some(r=>r.includes("SampleTerm"))).toBe(true);
  const before=requests.length;
  await page.evaluate(backend=>{
    const key="yomikura-library-sessions-v1";
    localStorage.setItem(key,JSON.stringify({[backend]:{marker:"22222222-2222-4222-8222-222222222222"}}));
    window.dispatchEvent(new StorageEvent("storage",{key}));
  },backend);
  await expect(page).toHaveURL(/browse\/sources$/);
  await expect(page.getByRole("searchbox",{name:"Search titles"})).toHaveValue("");
  expect(requests).toHaveLength(before);
});

test("private URL metadata and temporary layout are retired together",async({page})=>{
  await library(page);
  await page.getByRole("switch",{name:"Incognito reading"}).click();
  await page.goto("/library?creator=Secret");
  await page.getByRole("button",{name:"Display",exact:true}).click();
  await page.getByRole("button",{name:"List view"}).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:"Turn off Incognito"}).click();
  await expect(page).toHaveURL(/library$/);
  await page.getByRole("switch",{name:"Incognito reading"}).click();
  await page.getByRole("button",{name:"Display",exact:true}).click();
  await expect(page.getByRole("button",{name:"Grid view"})).toHaveAttribute("aria-pressed","true");
});

test("Settings reload cannot send the old backdrop search to another library",async({page})=>{
  await library(page);
  let count=0;
  page.on("request",r=>{
    if(r.url().endsWith("/api/graphql") && r.method()==="POST" && r.postDataJSON().operationName==="FetchSourceManga")count++;
  });
  await page.goto("/browse/search?q=PrivateNeedle");
  await expect.poll(()=>count).toBeGreaterThan(0);
  await nav(page,"settings").click();
  await expect(page).toHaveURL(/settings/);
  const before=count;
  await page.evaluate(backend=>{
    localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({[backend]:{marker:"22222222-2222-4222-8222-222222222222"}}));
  },backend);
  await page.reload();
  await expect(page.getByRole("heading",{name:"Appearance and theme",exact:true})).toBeVisible();
  await expect(page.locator(".source-picker")).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/browse\/sources$/);
  await expect(page.getByRole("searchbox",{name:"Search titles"})).toHaveValue("");
  expect(count).toBe(before);
});

for(const path of ["/library","/library/","/LIbrary"])test("local metadata from an old profile cannot return via Back after reload "+path,async({page})=>{
  await library(page);
  await page.goto(path+"?creator=Secret");
  await expect(shelf(page,"Weekend")).toBeAttached();
  await nav(page,"history").click();
  await expect(page).toHaveURL(/history$/);
  await page.evaluate(()=>{
    const settings=JSON.parse(localStorage.getItem("yomikura-settings")!);
    settings.state.activeProfileId="second";
    localStorage.setItem("yomikura-settings",JSON.stringify(settings));
  });
  await page.reload();
  await page.goBack();
  await expect(page).toHaveURL(/library$/);
  await expect(page.locator(".yomi-library-header input")).toHaveValue("");
});

test("a server notification opens its queue but Back restores the manually selected tab",async({page})=>{
  await library(page);
  await page.goto("/downloads#server");
  const tabs=page.locator(".dq-tabs");
  await expect(tabs.getByRole("button",{name:/On server/})).toHaveAttribute("aria-pressed","true");
  await tabs.getByRole("button",{name:"Storage"}).click();
  await nav(page,"history").click();
  await expect(page).toHaveURL(/history$/);
  await page.goBack();
  await expect(tabs.getByRole("button",{name:"Storage"})).toHaveAttribute("aria-pressed","true");
});

test("keyboard changes shelves without nudging the document or losing a deep position",async({page})=>{
  await library(page);
  const weekend=shelf(page,"Weekend");
  await weekend.click();
  await weekend.focus();
  await page.evaluate(()=>window.scrollTo({top:764,behavior:"instant"}));
  await page.keyboard.press("ArrowRight");
  await expect(shelf(page,"Evening")).toHaveAttribute("aria-pressed","true");
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(0);
  await page.keyboard.press("ArrowLeft");
  await expect(weekend).toHaveAttribute("aria-pressed","true");
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(764);
});

test("private metadata cannot carry a draft over a rapid same-route replacement",async({page})=>{
  await library(page);
  await page.getByRole("switch",{name:"Incognito reading"}).click();
  await page.goto("/library?creator=Secret");
  const search=page.locator(".yomi-library-header input");
  await expect(search).toBeVisible();
  await page.keyboard.press("Escape");
  await search.fill("private draft");
  await nav(page,"history").click();
  await nav(page,"library").click();
  await expect(page).toHaveURL(/library$/);
  await expect(search).toHaveValue("");
  await expect(page.getByRole("button",{name:"Turn off Incognito"})).toBeVisible();
});

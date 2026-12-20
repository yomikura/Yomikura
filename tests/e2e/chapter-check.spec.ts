import {expect, test, type Page} from "@playwright/test";
import {mockSdk} from "../../src/api/graphql/mockSdk";
import {desktopPreview} from "./fixtures/desktopPreview";

const server="http://127.0.0.1:45676";
const marker="11111111-1111-4111-8111-111111111111";
const check=(page:Page)=>page.getByRole("button",{name:"Check for new chapters",exact:true});
const full=(page:Page)=>page.getByRole("button",{name:"Refresh book and chapters",exact:true});

async function openBook(page:Page,desktop=false){
  if(desktop)await desktopPreview(page,1024,768,"light");
  else await page.setViewportSize({width:1440,height:900});
  await page.addInitScript(({server,marker,desktop})=>{
    localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({[server]:{marker}}));
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      activeProfileId:"reading",profiles:[{id:"reading",url:server,name:"Reading"}],
      serverBaseUrl:server,mockMode:false,connectionStatus:"connected",language:"en",
      themeMode:desktop?"light":"dark",colorPalette:desktop?"forest":"ember",
      experience:{chapterNotices:{enabled:false}},
    }}));
  },{server,marker,desktop});
  const state={marker,count:16,returnedId:42,reported:17,checks:[] as unknown[],writes:[] as string[],
    gate:undefined as Promise<void>|undefined,failed:false};
  const list=(count:number)=>Array.from({length:count},(_,i)=>({
    id:i+1,name:"Episode "+(i+1),chapterNumber:i+1,sourceOrder:i+1,isRead:i<16,
    lastPageRead:i<16?7:0,pageCount:8,isBookmarked:i===15,isDownloaded:false,
    uploadDate:"2026-11-03",scanlator:"Fixture",
  }));
  const base=await mockSdk.GetMangaDetails({id:10001});
  await page.route("**/api/graphql",async route=>{
    const {operationName:name,variables,query}=route.request().postDataJSON();
    const send=(data:unknown)=>route.fulfill({json:{data}});
    if(name==="YomikuraLibraryIdentity")return send({metas:{nodes:[{key:"yomikura.library.identity.v1",value:state.marker}]}});
    if(name==="GetMangaDetails")return send({manga:{...base.manga,id:state.returnedId,initialized:true,
      title:"The Paper Garden",chapters:{nodes:list(state.count)}}});
    if(name==="RefreshMigrationTarget"){
      state.checks.push(variables.input);
      await state.gate;
      if(state.failed)return route.fulfill({json:{errors:[{message:"Source unavailable"}]}});
      return send({fetchMangaAndChapters:{manga:{id:42},chapters:list(state.reported).map(({id})=>({id}))}});
    }
    if(/\bmutation\b/.test(query))state.writes.push(name);
    const method=(mockSdk as unknown as Record<string,(args:unknown)=>Promise<unknown>>)[name];
    return send(method?await method(variables):{__typename:"Query"});
  });
  await page.goto("/manga/42");
  await expect(page.getByRole("heading",{name:"16 Chapters",exact:true})).toBeVisible();
  await expect(check(page)).toBeVisible();
  return state;
}

for(const desktop of [false,true])test("check just this chapter list · "+(desktop?"Desktop":"Web"),async({page},info)=>{
  const state=await openBook(page,desktop);
  let release!:()=>void;
  state.gate=new Promise(resolve=>{release=resolve});
  const position=()=>page.locator(".yomi-chapter-rows").evaluate(node=>node.getBoundingClientRect().top);
  const top=await position();
  if(desktop){
    const surface=page.locator(".yomi-manga-detail");
    await expect(surface).toHaveCSS("transition-duration","0s");
    expect(await surface.evaluate(node=>getComputedStyle(node).paddingTop)).toBe("0px");
  }
  await check(page).press("Enter");
  await expect(page.getByRole("status").filter({hasText:"Checking chapters…"})).toBeVisible();
  await expect(full(page)).toBeDisabled();
  await expect(check(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(()=>state.checks.length).toBe(1);
  await expect(page.getByText("Episode 16",{exact:true})).toBeVisible();
  expect(Math.abs(await position()-top)).toBeLessThan(2);
  await page.screenshot({path:info.outputPath("checking.png"),animations:"disabled"});
  state.count=17;
  release();
  await expect(page.getByRole("heading",{name:"17 Chapters",exact:true})).toBeVisible();
  await expect(page.getByText("Episode 17",{exact:true})).toBeVisible();
  await expect(page.getByText("Added to the chapter list: 1",{exact:true})).toBeVisible();
  await expect(page.getByLabel("Bookmarked",{exact:true})).toHaveCount(1);
  await expect(page.locator(".yomi-chapter-read")).toHaveCount(16);
  await expect(check(page)).toBeFocused();
  await page.screenshot({path:info.outputPath("arrived.png"),animations:"disabled"});
  expect(state.checks).toEqual([{id:42,fetchManga:false,fetchChapters:true}]);
  await check(page).click();
  await expect(page.getByText("No additions to the chapter list.",{exact:true})).toBeVisible();
  expect(state.writes).toEqual([]);
});

for(const scenario of ["rejected","stale","replaced","incomplete","wrong book"])test("chapter check cannot claim success · "+scenario,async({page})=>{
  const state=await openBook(page);
  if(scenario==="incomplete")state.count=10;
  if(scenario==="wrong book"){state.count=17;state.returnedId=43}
  state.failed=scenario==="rejected";
  if(scenario==="replaced")state.marker="22222222-2222-4222-8222-222222222222";
  await check(page).click();
  await expect(page.getByText("Couldn’t confirm the update. Check this book again later.",{exact:true})).toBeVisible();
  await expect(page.getByRole("heading",{name:"16 Chapters",exact:true})).toBeVisible();
  await expect(page.getByLabel("Bookmarked",{exact:true})).toHaveCount(1);
  expect(state.checks).toHaveLength(scenario==="replaced"?0:1);
  await expectSnapshot(page,16);
  expect(state.writes).toEqual([]);
});

for(const change of ["navigation","incognito"])test("pending identity prevents a stale chapter request · "+change,async({page})=>{
  const state=await openBook(page);
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve});
  let waiting=false;
  await page.route("**/api/graphql",async route=>{
    if(route.request().postDataJSON().operationName!=="YomikuraLibraryIdentity")return route.fallback();
    waiting=true;
    await gate;
    return route.fallback();
  });
  try{
    await check(page).click();
    await expect.poll(()=>waiting).toBe(true);
    if(change==="navigation"){
      await page.keyboard.press("Alt+3");
      await expect(page).toHaveURL(/\/history$/);
      await expect(check(page)).toHaveCount(0);
    }else{
      await page.getByRole("switch",{name:"Incognito reading"}).click();
      await expect(page).toHaveURL(/\/library$/);
      await expect(check(page)).toHaveCount(0);
    }
  }finally{release()}
  if(change==="navigation")await expect(page.getByRole("heading",{name:"No reading history yet"})).toBeVisible();
  else await expect(page.getByRole("switch",{name:"Incognito reading"})).toBeChecked();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  expect(state.checks).toEqual([]);
  await expect(page.getByText("Added to the chapter list: 1")).toHaveCount(0);
});

async function expectSnapshot(page:Page,count:number){
  const saved=await page.evaluate(async()=>{
    const open=indexedDB.open("yomikura-library-metadata-v1");
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      open.onsuccess=()=>resolve(open.result);
      open.onerror=()=>reject(open.error);
    });
    const request=db.transaction("snapshots").objectStore("snapshots").getAll();
    try{return await new Promise((resolve,reject)=>{
      request.onsuccess=()=>resolve(request.result.filter(item=>JSON.parse(item.key)[1]==="manga:42")
        .map(({value:{manga}})=>[manga.id,manga.chapters.nodes.length]));
      request.onerror=()=>reject(request.error);
    })}finally{db.close()}
  });
  expect(saved).toEqual([[42,count]]);
}

test("a late automatic read cannot replace the verified list or its offline snapshot",async({page})=>{
  const state=await openBook(page);
  await page.evaluate(()=>{
    const request=window.fetch.bind(window);
    let hold=true;
    window.fetch=async (url,init)=>{
      const result=await request(url,init);
      if(hold && typeof init?.body==="string" && init.body.includes('"operationName":"GetMangaDetails"')){
        hold=false;
        // Deliver a real prior response late, even when the caller has aborted.
        const bytes=await result.arrayBuffer();
        document.body.dataset.held="true";
        await new Promise(resolve=>window.addEventListener("release-details",resolve,{once:true}));
        document.body.dataset.cancelled=String(init.signal?.aborted);
        return new Response(bytes,{headers:result.headers});
      }
      return result;
    };
    window.dispatchEvent(new Event("visibilitychange"));
  });
  try{
    await expect(page.locator("body")).toHaveAttribute("data-held","true");
    state.count=17;
    await check(page).click();
    await expect(page.getByText("Added to the chapter list: 1",{exact:true})).toBeVisible();
  }finally{await page.evaluate(()=>window.dispatchEvent(new Event("release-details")))}
  await expect(page.locator("body")).toHaveAttribute("data-cancelled","true");
  await expect(page.getByRole("heading",{name:"17 Chapters",exact:true})).toBeVisible();
  await expectSnapshot(page,17);
});

test("app reduced motion never interpolates loading padding into Book Details",async({page})=>{
  await page.emulateMedia({reducedMotion:"no-preference"});
  await openBook(page);
  const detail=page.locator(".yomi-manga-detail");
  const result=await detail.evaluate(node=>{
    // Reproduce a reused route container without relying on browser scheduling.
    const root=document.documentElement;
    root.classList.add("reduce-motion");
    const shell=document.createElement("div");
    root.append(shell);
    try{
      shell.className="yomi-workspace";
      const from=getComputedStyle(shell).paddingTop;
      shell.className=node.className;
      return [from,getComputedStyle(shell).paddingTop,shell.getAnimations().length];
    }finally{shell.remove();root.classList.remove("reduce-motion")}
  });
  expect(result).toEqual(["36px","0px",0]);
});

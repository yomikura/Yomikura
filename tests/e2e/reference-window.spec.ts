import {mockSdk} from "../../src/api/graphql/mockSdk";
import {chapterConnection} from "./fixtures/chapterConnection";
import {test,expect,type Page} from "@playwright/test";
import {desktopPreview} from "./fixtures/desktopPreview";

const openName="Open in reference window";
async function setup(page:Page,rtl=false){
  await desktopPreview(page,1280,800,"dark");
  await page.addInitScript(reverse=>{
    const prefs=JSON.parse(localStorage.getItem("yomikura-settings")!);
    prefs.state.readerMode=reverse?"RTL":"LTR";
    prefs.state.pageSpread="SINGLE";
    localStorage.setItem("yomikura-settings",JSON.stringify(prefs));
    const win=window as any;
    win.opened=[];
    win.retired=[];
    const bridge=win.__TAURI_INTERNALS__,invoke=bridge.invoke;
    bridge.invoke=(cmd:string,data:any)=>{
      if(cmd==="open_reference"){
        if(win.locked)return Promise.reject("Locked");
        win.opened.push(data.ticket);
        return Promise.resolve();
      }
      if(cmd==="close_reference"){win.retired.push(data.ticket);return Promise.resolve()}
      return invoke(cmd,data);
    };
  },rtl);
  await page.goto("/reader/20001");
  await expect(page.getByRole("region",{name:"Reading surface"})).toHaveAttribute("aria-busy","false");
}
const moveName="Move chapter to new window";
async function launch(page:Page,name=openName){
  const action=page.getByRole("button",{name:"Page actions",exact:true});
  await action.click();
  const start=page.getByRole("menuitem",{name,exact:true});
  const count=await page.evaluate(()=>(window as any).opened.length);
  await start.press("Enter");
  await expect.poll(()=>page.evaluate(()=>(window as any).opened.length)).toBe(count+1);
  const ticket=await page.evaluate(()=>(window as any).opened.at(-1));
  const child=await page.context().newPage();
  await child.setViewportSize({width:960,height:768});
  await child.addInitScript(t=>{(window as any).__yomiReference=t},ticket);
  await child.goto("/reference.html");
  await expect(child.locator("img")).toBeVisible();
  if(name===moveName)expect(await child.locator("#pages").evaluate(node=>node.inert)).toBe(false);
  await expect(start).toHaveCount(0);
  return child;
}

for(const rtl of [false,true])test("independent chapter reference · RTL "+rtl,async({page},info)=>{
  await setup(page,rtl);
  const before=await page.locator("[data-reader-page-previews]").getAttribute("data-reader-page-previews");
  const child=await launch(page);
  await expect(child.locator("output")).toHaveText("1 / 2");
  await child.keyboard.press(rtl?"ArrowLeft":"ArrowRight");
  await expect(child.locator('img[alt="2 / 2"]')).toBeVisible();
  await child.getByRole("button",{name:"Full width",exact:true}).click();
  await expect(child.locator("img")).toHaveClass("wide");
  await expect(page.locator("[data-reader-page-previews]")).toHaveAttribute("data-reader-page-previews",before!);
  await child.keyboard.press("0");
  if(!rtl)await child.screenshot({path:info.outputPath("reference.png")});
  await child.keyboard.press("Escape");
  await expect.poll(()=>page.evaluate(()=>(window as any).retired.length)).toBe(1);
  await expect(child.locator("body")).toBeHidden();
  await expect(page).toHaveURL(/reader\/20001$/);
});
test("reference survives ordinary navigation but retires on Incognito",async({page})=>{
  await setup(page);
  const child=await launch(page);
  await page.bringToFront();
  await page.locator(".yomi-reader-back").click();
  await expect(page).toHaveURL(/manga\/10001$/);
  await child.locator("#next").click();
  await expect(child.locator('img[alt="2 / 2"]')).toBeVisible();
  await page.getByRole("switch",{name:"Incognito reading"}).click();
  await expect(child.locator("body")).toBeHidden();
  await expect(child.locator("img")).not.toHaveAttribute("src",/.+/);
});
test("locked host refuses reference and leaves page tools usable",async({page})=>{
  await setup(page);
  await page.evaluate(()=>{(window as any).locked=true});
  await page.getByRole("button",{name:"Page actions",exact:true}).click();
  const start=page.getByRole("menuitem",{name:openName,exact:true});
  await start.click();
  await expect(page.getByText(/Window unavailable/)).toBeVisible();
  await expect(start).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button",{name:"Page actions",exact:true})).toBeFocused();
});
test("browser reader does not advertise a native window",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true}})));
  await page.goto("/reader/20001");
  await page.getByRole("button",{name:"Page actions",exact:true}).click();
  await expect(page.getByRole("menuitem",{name:"Open image",exact:true})).toBeVisible();
  await expect(page.getByRole("menuitem",{name:openName})).toHaveCount(0);
});

test("restoring while the second page loads retires every reference",async({page})=>{
  await setup(page);
  const first=await launch(page);
  await page.bringToFront();
  const second=await launch(page);
  await page.evaluate(()=>{
    const request=window.fetch.bind(window);
    window.fetch=async (url,init)=>{
      if(String(url).endsWith("/demo/paper-garden-page.webp")){
        document.body.dataset.holding="true";
        await new Promise(resolve=>window.addEventListener("finish-page",resolve,{once:true}));
        document.body.dataset.aborted=String(init?.signal?.aborted);
      }
      return request(url,init);
    };
  });
  try{
    await second.locator("#next").click();
    await expect(page.locator("body")).toHaveAttribute("data-holding","true");
    await page.evaluate(()=>window.dispatchEvent(new Event("yomikura-library-restore-changed")));
    await expect.poll(()=>page.evaluate(()=>(window as any).retired.length)).toBe(2);
  }finally{await page.evaluate(()=>window.dispatchEvent(new Event("finish-page")))}
  await expect(page.locator("body")).toHaveAttribute("data-aborted","true");
  for(const view of [first,second]){
    await expect(view.locator("body")).toBeHidden();
    await expect(view.locator("img")).not.toHaveAttribute("src",/.+/);
    await expect(view.locator("#title")).toBeEmpty();
  }
});

test("a slow page cannot replace a newer choice and failures can retry",async({page})=>{
  await setup(page);
  const child=await launch(page);
  await page.evaluate(()=>{
    const request=window.fetch.bind(window);
    let visits=0;
    window.fetch=async(url,init)=>{
      if(String(url).endsWith("/demo/paper-garden-page.webp")){
        if(++visits===1)return new Response(null,{status:503});
        if(visits===2){
          document.body.dataset.held="yes";
          await new Promise(resolve=>window.addEventListener("finish-page",resolve,{once:true}));
          document.body.dataset.aborted=String(init?.signal?.aborted);
        }
      }
      return request(url,init);
    };
  });
  await child.getByRole("button",{name:"Next page"}).click();
  await expect(child.getByRole("status").filter({hasText:"This page couldn’t be opened."})).toBeVisible();
  await child.getByRole("button",{name:"Retry"}).click();
  try{
    await expect(page.locator("body")).toHaveAttribute("data-held","yes");
    await child.keyboard.press("ArrowLeft");
    await expect(child.locator('img[alt="1 / 2"]')).toBeVisible();
  }finally{await page.evaluate(()=>window.dispatchEvent(new Event("finish-page")))}
  await expect(page.locator("body")).toHaveAttribute("data-aborted","true");
  await expect(child.locator('img[alt="1 / 2"]')).toBeVisible();
  await child.keyboard.press("ArrowRight");
  await expect(child.locator('img[alt="2 / 2"]')).toBeVisible();
});

test("a host-destroyed window retires the page channel",async({page})=>{
  await setup(page);
  const view=await launch(page);
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent("yomikura-reference-closed",{detail:(window as any).opened[0]})));
  await expect(view.locator("body")).toBeHidden();
  expect(await page.evaluate(()=>(window as any).retired)).toEqual([]);
});

test("a reference starts at the current page and never seeks the main reader",async({page})=>{
  await setup(page);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('[data-reader-page-previews="2"]')).toBeAttached();
  const view=await launch(page);
  await expect(view.locator('img[alt="2 / 2"]')).toBeVisible();
  await view.keyboard.press("ArrowLeft");
  await expect(view.locator('img[alt="1 / 2"]')).toBeVisible();
  await expect(page.locator('[data-reader-page-previews="2"]')).toBeAttached();
});

test("a replaced source edition never displays its page or writes reader progress",async({page})=>{
  await desktopPreview(page,1024,768,"light");
  const server="http://127.0.0.1:45676";
  const marker="11111111-1111-4111-8111-111111111111";
  const chapter={id:12,name:"Episode 1",chapterNumber:1,sourceOrder:1,mangaId:10002,pageCount:3,
    url:"/chapter/12",isRead:false,isBookmarked:false,lastPageRead:0,scanlator:"A",
    manga:{title:"山と月 • Moon",sourceId:"27",id:10002,url:"/series/moon"}};
  const requests:string[]=[];
  let replace=false,duplicate=false,samples=0;
  await page.addInitScript(({server,marker})=>{
    localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({[server]:{marker}}));
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      activeProfileId:"reading",profiles:[{id:"reading",url:server,name:"Reading"}],serverBaseUrl:server,
      mockMode:false,readerMode:"LTR",pageSpread:"SINGLE",connectionStatus:"connected",
      autoDownloadCount:0,experience:{reader:{showReadingMode:false}},
    }}));
    const win=window as any;
    win.opened=[];win.retired=[];
    const bridge=win.__TAURI_INTERNALS__,invoke=bridge.invoke;
    bridge.invoke=(cmd:string,data:any)=>{
      if(cmd==="open_reference"){win.opened.push(data.ticket);return Promise.resolve()}
      if(cmd==="close_reference"){win.retired.push(data.ticket);return Promise.resolve()}
      return invoke(cmd,data);
    };
  },{server,marker});
  await page.route("**/api/graphql",async route=>{
    const {operationName:name,variables,query}=route.request().postDataJSON();
    const send=(data:unknown)=>route.fulfill({json:{data}});
    if(name==="YomikuraLibraryIdentity")return send({metas:{nodes:[{key:"yomikura.library.identity.v1",value:marker}]}});
    if(name==="GetSampleEdition"){
      samples++;
      return send({chapters:{totalCount:duplicate?2:1,nodes:[replace?{...chapter,url:"/new"}:chapter]}});
    }
    if(name==="GetChapter")return send({chapter});
    if(name==="GetReadingChapters")return send(chapterConnection(chapter.mangaId,[chapter]));
    if(/\bmutation\b/.test(query))requests.push(name);
    if(name==="UpdateChapterProgress"){
      Object.assign(chapter,variables.input.patch);
      return send({updateChapter:{chapter}});
    }
    if(name==="FetchChapterPages")return send({fetchChapterPages:{pages:[0,1,2].map(p=>server+"/api/v1/manga/10002/chapter/1/page/"+p)}});
    const method=(mockSdk as unknown as Record<string,(args:unknown)=>Promise<unknown>>)[name];
    return send(method?await method(variables):{__typename:"Query"});
  });
  let watched=false,images=0;
  await page.route("**/api/v1/manga/*/chapter/*/page/*",async route=>{
    if(watched && route.request().resourceType()==="fetch"){
      images++;
      if(route.request().url().endsWith("/1"))replace=true;
    }
    await route.fulfill({path:"public/demo/paper-garden-page.webp",contentType:"image/webp",headers:{"access-control-allow-origin":"*"}});
  });
  await page.goto("/reader/12");
  await expect(page.getByRole("region",{name:"Reading surface"})).toHaveAttribute("aria-busy","false");
  // Settle the main reader's own first-page sync before measuring the reference.
  await expect.poll(()=>requests.filter(n=>n==="UpdateChapterProgress").length).toBe(1);
  watched=true;
  const view=await launch(page);
  await expect(view.locator("#title")).toHaveText(chapter.manga.title);
  await expect(view.locator('img[alt="1 / 3"]')).toBeVisible();
  const prior=requests.slice();
  expect(samples).toBe(2);
  await view.locator("#next").click();
  await expect(view.locator("#retry")).toBeVisible();
  expect(samples).toBe(4);
  await expect(view.locator("img")).toBeHidden();
  const before=images;
  replace=false;duplicate=true;
  await view.locator("#retry").click();
  await expect.poll(()=>samples).toBe(5);
  await expect(view.locator("#retry")).toBeVisible();
  expect(images).toBe(before);
  expect(requests).toEqual(prior);
  await page.evaluate(marker=>{localStorage.setItem("yomikura-library-restores-v1",JSON.stringify({"http://127.0.0.1:45676":{token:marker}}))},marker);
  await view.locator("#retry").click();
  await expect(view.locator("body")).toBeHidden();
  expect(samples).toBe(5);
});

for(const change of ["replacement","damaged bytes","translation","offline reading"])test("a saved reference stays bound to its original copy · "+change,async({page})=>{
  await desktopPreview(page,1024,768,"light");
  const server="http://127.0.0.1:45676";
  const marker="11111111-1111-4111-8111-111111111111";
  const id=12;
  const key=server+"::"+id+"::library:"+marker;
  await page.addInitScript(({server,marker})=>{
    localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({[server]:{marker}}));
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      activeProfileId:"reading",profiles:[{id:"reading",url:server,name:"Reading"}],serverBaseUrl:server,
      mockMode:false,readerMode:"LTR",pageSpread:"SINGLE",connectionStatus:"disconnected",
      autoDownloadCount:0,experience:{reader:{showReadingMode:false}},
    }}));
    const win=window as any;
    win.opened=[];win.retired=[];
    const bridge=win.__TAURI_INTERNALS__,invoke=bridge.invoke;
    bridge.invoke=(cmd:string,data:any)=>{
      if(cmd==="open_reference"){win.opened.push(data.ticket);return Promise.resolve()}
      if(cmd==="close_reference"){win.retired.push(data.ticket);return Promise.resolve()}
      return invoke(cmd,data);
    };
  },{server,marker});
  await page.goto("/library");
  await page.evaluate(async({key,server,marker,id})=>{
    const pages=[0,1].map(i=>server+"/api/v1/manga/42/chapter/1/page/"+i);
    const cache=await caches.open("yomikura-page-cache");
    const bytes=await (await fetch("/demo/paper-garden-page.webp")).arrayBuffer();
    const checksum=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))));
    for(const url of pages)await cache.put(url,new Response(bytes,{headers:{"Content-Type":"image/webp"}}));
    const db=await new Promise<IDBDatabase>((ok,fail)=>{
      const r=indexedDB.open("yomikura-offline",4);
      r.onupgradeneeded=()=>{
        const db=r.result;
        for(const [store,key,fields] of [
          ["chapters","cacheKey",["serverBaseUrl","id","mangaId"]],
          ["reading-history","historyKey",["serverBaseUrl","readAt","mangaId"]],
          ["download-jobs","jobKey",["serverBaseUrl","updatedAt"]],
        ] as const){
          const table=db.createObjectStore(store,{keyPath:key});
          fields.forEach(field=>table.createIndex(field,field));
        }
      };
      r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);
    });
    await new Promise<void>((ok,fail)=>{
      const tx=db.transaction("chapters","readwrite");
      tx.objectStore("chapters").put({cacheKey:key,serverBaseUrl:server,libraryId:marker,id,
        name:"Saved sample",mangaId:42,mangaTitle:"Offline fixture",chapterNumber:1,
        sourceOrder:1,pageCount:2,pages,cachedUrls:pages,cachedAt:100,totalSizeBytes:bytes.byteLength*2,
        isRead:false,lastPageRead:0,scanlator:"A",uploadDate:"123",
        downloadCheckpoint:{manifest:"fixture",pages:pages.map(url=>({url,size:bytes.byteLength,checksum}))}});
      tx.oncomplete=()=>ok();tx.onabort=()=>fail(tx.error);
    });
    db.close();
  },{key,server,marker,id});
  await page.goto("/reader/12");
  await expect(page.getByRole("region",{name:"Reading surface"})).toHaveAttribute("aria-busy","false",{timeout:15000});
  const child=await launch(page,change==="offline reading"?moveName:openName);
  await child.locator("#next").click();
  await expect(child.locator('img[alt="2 / 2"]')).toBeVisible();
  if(change==="offline reading"){
    await expect.poll(()=>position(page,12)).toMatchObject({index:1,read:true});
    await child.keyboard.press("Escape");
    await page.goto("/reader/12");
    await expect(page.locator('[data-reader-page-previews="2"]')).toBeVisible({timeout:15000});
    return;
  }
  await page.evaluate(async({key,server,change})=>{
    if(change==="damaged bytes"){
      const cache=await caches.open("yomikura-page-cache");
      const image=await fetch("/demo/moonlit-courier-page.webp");
      await cache.put(server+"/api/v1/manga/42/chapter/1/page/0",image);
      return;
    }
    await new Promise<void>((ok,fail)=>{
      const db=indexedDB.open("yomikura-offline");
      db.onsuccess=()=>{
        const tx=db.result.transaction("chapters","readwrite");
        const table=tx.objectStore("chapters");
        const read=table.get(key);
        read.onsuccess=()=>{
          const row=read.result;
          if(change==="replacement")row.pages=[...row.pages].reverse();
          else row.scanlator="B";
          table.put(row);
        };
        tx.oncomplete=()=>{db.result.close();ok()};
        tx.onabort=()=>fail(tx.error);
      };
      db.onerror=()=>fail(db.error);
    });
  },{key,server,change});
  await child.locator("#prev").click();
  await expect(child.locator("#retry")).toBeVisible();
  await expect(child.locator("img")).toBeHidden();
});

async function position(page:Page,id=20001){
  return page.evaluate(async id=>{
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      const req=indexedDB.open("yomikura-progress");
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
    try{
      return await new Promise<{index:number;read:boolean;seq:number}>((resolve,reject)=>{
        const req=db.transaction("heads").objectStore("heads").getAll();
        req.onsuccess=()=>{
          const h=req.result.find(row=>row.chapter.chapterId===id);
          resolve({index:h?.patch.lastPageRead,read:h?.patch.isRead,seq:h?.sequence});
        };
        req.onerror=()=>reject(req.error);
      });
    }finally{db.close()}
  },id);
}

test("moving the chapter saves only displayed pages and preserves a return to page one",async({page},info)=>{
  await setup(page);
  await expect.poll(()=>position(page)).toMatchObject({index:0,read:false});
  const before=await position(page);
  const child=await launch(page,moveName);
  await expect(page).toHaveURL(/manga\/10001$/);
  const hint=child.locator("#hint");
  await expect(hint).toContainText("Page turns");
  await hint.evaluate(el=>{
    new MutationObserver(()=>el.setAttribute("data-changed","yes")).observe(el,{childList:true,characterData:true,subtree:true});
  });
  expect(await position(page)).toEqual(before);
  await child.keyboard.press("ArrowRight");
  await expect.poll(()=>position(page)).toMatchObject({index:1,read:true});
  await expect(hint).not.toHaveAttribute("data-changed","yes");
  await child.screenshot({path:info.outputPath("reading-window.png")});
  await child.keyboard.press("ArrowLeft");
  await expect(child.locator('img[alt="1 / 2"]')).toBeVisible();
  await child.keyboard.press("Escape");
  await expect.poll(()=>position(page)).toMatchObject({index:0,read:true});
});
test("a moved window yields before the main reader resumes the same chapter",async({page})=>{
  await setup(page,true);
  // Deliver a real query invalidation between the history replacement
  // and the outgoing reader's unmount. It must not take the chapter back.
  await page.evaluate(()=>{
    const replace=history.replaceState.bind(history);
    history.replaceState=(...args)=>{
      replace(...args);
      if(location.pathname==="/manga/10001"){
        history.replaceState=replace;
        queueMicrotask(()=>{
          document.body.dataset.invalidated=String(!!document.querySelector("[data-reader-session]"));
          dispatchEvent(new CustomEvent("yomikura-progress-changed",{detail:{
            backendKey:JSON.stringify(["demo","http://127.0.0.1:4567"]),kind:"changed",
          }}));
        });
      }
    };
  });
  const child=await launch(page,moveName);
  await expect(page.locator("body")).toHaveAttribute("data-invalidated","true");
  await child.keyboard.press("ArrowLeft");
  await expect.poll(()=>position(page)).toMatchObject({index:1,read:true});
  await page.bringToFront();
  await page.evaluate(()=>{
    history.pushState({key:"return"},"","/reader/20001");
    dispatchEvent(new PopStateEvent("popstate",{state:history.state}));
  });
  await expect(child.locator("body")).toBeHidden();
  await expect(page.locator('[data-reader-page-previews="2"]')).toBeVisible();
});
test("a newer position prevents a moved chapter from overwriting progress",async({page})=>{
  await setup(page);
  const child=await launch(page,moveName);
  await page.evaluate(async()=>{
    const req=indexedDB.open("yomikura-progress");
    await new Promise<void>((resolve,reject)=>{
      req.onsuccess=()=>{
        const tx=req.result.transaction("heads","readwrite");
        const store=tx.objectStore("heads"),all=store.getAll();
        all.onsuccess=()=>{
          const head=all.result.find(h=>h.chapter.chapterId===20001);
          store.put({...head,stripRevision:(head.stripRevision??0)+1,serverRevision:(head.serverRevision??0)+1});
        };
        tx.oncomplete=()=>{req.result.close();resolve()};
        tx.onabort=()=>reject(tx.error);
      };
    });
  });
  const before=await position(page);
  await child.locator("#next").click();
  await expect(child.locator("#hint")).toContainText("Progress changed elsewhere");
  expect(await position(page)).toEqual(before);
});
for(const retry of [false,true])test("a moved chapter reports local storage failure · retry "+retry,async({page})=>{
  await setup(page);
  const child=await launch(page,moveName);
  await page.evaluate(()=>{
    const original=IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add=function(...args){
      if(this.name==="operations"){
        IDBObjectStore.prototype.add=original;
        throw new DOMException("Test quota","QuotaExceededError");
      }
      return original.apply(this,args);
    };
  });
  await child.locator("#next").click();
  await expect(child.locator("#save-again")).toBeVisible();
  expect(await position(page)).toMatchObject({index:0,read:false});
  if(!retry){
    await child.keyboard.press("Escape");
    await expect(page.getByText("Reading progress couldn’t be saved.",{exact:true})).toBeVisible();
    expect(await position(page)).toMatchObject({index:0,read:false});
    return;
  }
  await child.locator("#save-again").click();
  await expect(child.locator("#hint")).toContainText("Page turns");
  expect(await position(page)).toMatchObject({index:1,read:true});
  await page.bringToFront();
  await page.getByRole("switch",{name:"Incognito reading"}).click();
  await expect(child.locator("body")).toBeHidden();
});

test("failed move keeps the main reader and its position",async({page})=>{
  await setup(page);
  await page.evaluate(()=>{
    const load=window.fetch.bind(window);
    window.fetch=(url,init)=>String(url).includes("/demo/") ? Promise.resolve(new Response(null,{status:503})) : load(url,init);
  });
  await page.getByRole("button",{name:"Page actions",exact:true}).click();
  const action=page.getByRole("menuitem",{name:moveName});
  await action.click();
  await expect.poll(()=>page.evaluate(()=>(window as any).opened.length)).toBe(1);
  const ticket=await page.evaluate(()=>(window as any).opened[0]);
  const child=await page.context().newPage();
  await child.addInitScript(t=>{(window as any).__yomiReference=t},ticket);
  await child.goto("/reference.html");
  await expect(page.getByText(/Window unavailable/)).toBeVisible();
  await expect(page).toHaveURL(/reader\/20001$/);
  await expect(action).toBeEnabled();
  expect(await position(page)).toMatchObject({index:0,read:false});
  await expect(child.locator("body")).toBeHidden();
});

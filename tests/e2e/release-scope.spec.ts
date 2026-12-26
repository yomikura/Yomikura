import {expect,test,type Page} from "@playwright/test";
import {mockSdk} from "../../src/api/graphql/mockSdk";

const server="http://127.0.0.1:45672", marker="11111111-1111-4111-8111-111111111111";
const button=(page:Page,name:string)=>page.getByRole("button",{name,exact:true});
const notice=(page:Page)=>page.getByRole("complementary",{name:"New chapters"});
async function fixture(page:Page,opts:{quiet?:boolean;filtered?:boolean;incognito?:boolean;badge?:boolean;language?:string}={}) {
  const key=JSON.stringify(["live",server]);
  const owner=JSON.stringify(["reading",key,marker]);
  const start=Date.now()-60000;
  const state={running:false,failed:false,beforeReply:undefined as undefined | (()=>Promise<void>),missing:false,unrelated:false,start,completed:[42],read:false,newer:false,empty:false,requests:0,mutations:[] as string[],marker};
  await page.addInitScript(({server,marker,opts,key,owner})=>{
    if(!localStorage.getItem("yomikura-settings")){
      localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({[server]:{marker}}));
      localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
        language:opts.language??"en",serverBaseUrl:server,activeProfileId:"reading",profiles:[{id:"reading",url:server,name:"Reading"}],
        mockMode:false,connectionStatus:"connected",chapterPolicies:{[JSON.stringify([key,"42",marker])]:{scanlator:"Sun"}},
        experience:{incognito:!!opts.incognito,chapterNotices:{enabled:true,showBadge:!!opts.badge,quietFrom:opts.quiet?"22:00":"",quietUntil:opts.quiet?"07:00":""}}
      }}));
      if(opts.filtered)localStorage.setItem("yomi-updates-scope:"+owner,JSON.stringify({include:[1],exclude:[2],respectGroups:true}));
    }
    if(opts.badge){
      const original=window.matchMedia.bind(window);
      window.matchMedia=q=>q==="(display-mode: standalone)"?original("(min-width: 1px)"):original(q);
      Object.defineProperty(navigator,"setAppBadge",{configurable:true,value:async(n:number)=>{sessionStorage.setItem("badge",String(n));}});
      Object.defineProperty(navigator,"clearAppBadge",{value:async()=>sessionStorage.setItem("badge","0")});
    }
  },{server,marker,opts,key,owner});
  const entry=(id:number,book:number,scanlator:string,ids:number[])=>({
    id,mangaId:book,name:"Episode "+id,chapterNumber:id,scanlator,isRead:state.read && book===42,
    isDownloaded:false,isBookmarked:false,lastPageRead:0,pageCount:10,uploadDate:start,fetchedAt:String(Math.floor(start/1000)+2),
    manga:{id:book,title:"Title "+book,thumbnailUrl:null,inLibraryAt:String(start-86400000),categories:{nodes:ids.map(id=>({id}))}},
  });
  await page.route("**/api/graphql",async route=>{
    const {query,variables={},operationName}=route.request().postDataJSON();
    const name=operationName||/\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1];
    const send=(data:unknown)=>route.fulfill({json:{data}});
    if(name==="UpdateLibrary" || name==="UpdateChapterProgress")state.mutations.push(name);
    if(name==="YomikuraLibraryIdentity")return send({metas:{nodes:[{key:"yomikura.library.identity.v1",value:state.marker}]}});
    const jobsInfo={totalJobs:1,finishedJobs:state.running?0:1,isRunning:state.running,skippedMangasCount:0};
    if(name==="GetLibraryUpdateStatus")return send({lastUpdateTimestamp:{timestamp:String(state.start)},libraryUpdateStatus:{jobsInfo}});
    if(name==="GetLibraryUpdateResults")return send({libraryUpdateStatus:{jobsInfo,mangaUpdates:state.completed.map(id=>({status:state.failed?"FAILED":"COMPLETE",manga:{id,title:"Title "+id}}))}});
    if(name==="GetCategories")return send({categories:{nodes:state.missing ? [{id:1,name:"Morning"}]:[{id:1,name:"Morning"},{id:2,name:"Hidden"}]}});
    if(name==="GetUpdates"){
      state.requests++;
      const first=[entry(2,42,"Moon",[1]),entry(3,43,"Sun",[1,2]),...(state.unrelated?[entry(7,47,"Sun",[1])]:[])];
      const second=state.empty?[]:[entry(1,42,"Sun",[1]),...(state.newer?[entry(4,42,"Sun",[1])]:[])];
      const next=!variables.after;
      if(!next && variables.filter?.mangaId && state.beforeReply) await state.beforeReply();
      return send({chapters:{nodes:next?first:second,pageInfo:{hasNextPage:next,endCursor:next?"older":null}}});
    }
    const method=(mockSdk as unknown as Record<string,(args:unknown)=>Promise<unknown>>)[name];
    return send(method?await method(variables):{__typename:"Query"});
  });
  return state;
}

test("scoped arrivals cross a hidden first page and separate seen, unread and equal-time discoveries",async({page})=>{
  const state=await fixture(page,{filtered:true,badge:true});
  await page.goto("/updates");
  await expect(button(page,"Mark 1 as seen")).toBeEnabled();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(notice(page)).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("badge"))).toBe("1");
  await button(page,"Mark 1 as seen").click();
  await expect(button(page,"Marked as seen")).toBeDisabled();
  await expect(page.getByRole("article")).toContainText("1 unread");
  await page.getByLabel("Unseen only").check();
  await expect(page.getByRole("article")).toHaveCount(0);
  state.newer=true;
  await button(page,"Refresh feed").click();
  await expect(button(page,"Mark 1 as seen")).toBeEnabled();
  await expect(page.getByRole("article")).toContainText("Episode 4");
  expect(await page.evaluate(()=>sessionStorage.getItem("badge"))).toBe("1");
  expect(state.mutations).toEqual([]);
});

test("excluded group and collection never produce a notice or positive badge",async({page})=>{
  const state=await fixture(page,{filtered:true,badge:true});
  state.empty=true;
  await page.goto("/updates");
  await expect.poll(()=>page.evaluate(()=>Object.keys(localStorage).some(key=>key.startsWith("yomikura-chapter-notice-v1:")))).toBe(true);
  await expect(notice(page)).toHaveCount(0);
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("badge"))).toBe("0");
  await expect(button(page,"Check for updates")).toBeVisible();
  await button(page,"Release filters · 2").click();
  await page.getByLabel("Use each book’s scanlator filter").uncheck();
  await expect(page.getByRole("article")).toContainText("Episode 2");
  await expect(page.getByRole("article")).toHaveCount(1);
});

test("incognito does not record seen or publish a notice",async({page})=>{
  await fixture(page,{incognito:true,badge:true});
  await page.goto("/updates");
  await expect(page.getByRole("article").first()).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await expect(page.getByLabel("Unseen only")).toHaveCount(0);
  expect(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes("updates-seen")||k.includes("chapter-notice-v1")))).toEqual([]);
});

test("a quiet-hour discovery survives a later empty check and can be dismissed",async({page})=>{
  await page.clock.setFixedTime(new Date(2026,10,15,23));
  const state=await fixture(page,{quiet:true,filtered:true});
  const ledger=()=>page.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith("yomikura-chapter-notice-v1:"))??"")??"{}"));
  await page.goto("/updates");
  await expect.poll(async()=>(await ledger()).pending).toBe(state.start);
  await expect(notice(page)).toHaveCount(0);
  state.completed=[];state.start+=40000;
  await page.reload();
  await expect.poll(async()=>(await ledger()).checked).toBe(state.start);
  await page.clock.setFixedTime(new Date(2026,10,16,8));
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(notice(page)).toBeVisible();
  await expect(notice(page)).not.toContainText("Title");
  await button(page,"Dismiss new chapters notice").click();
  await expect.poll(async()=>(await ledger()).pending).toBeUndefined();
  await page.reload();
  await expect(page.getByRole("article")).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
});

test("collection exclusions and exact scanlator filters persist independently of seen history",async({page},info)=>{
  await page.setViewportSize({width:390,height:844});
  await fixture(page);
  await page.goto("/updates");
  await button(page,"Release filters").click();
  await button(page,"Morning · Any").click();
  await button(page,"Hidden · Any").click();
  await button(page,"Hidden · Include").click();
  await page.getByLabel("Use each book’s scanlator filter").check();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Episode 1");
  await page.screenshot({path:info.outputPath("filters.png")});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.reload();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Episode 1");
  await button(page,"Select chapters").click();
  await button(page,"Select visible").click();
  await expect(page.getByText("1 visible selected")).toBeVisible();
  await button(page,"Release filters · 2").click();
  await button(page,"Morning · Include").click();
  await expect(page.getByText("0 visible selected")).toBeVisible();
});

test("a deleted collection does not silently broaden an excluded feed",async({page})=>{
  const state=await fixture(page,{filtered:true,badge:true});
  state.missing=true;
  await page.goto("/updates");
  await expect(page.getByText(/Release filters need review/)).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(notice(page)).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("badge"))).toBe("0");
  await button(page,"Release filters · 2").click();
  await button(page,"Reset release filters").click();
  await expect(page.getByRole("article")).toHaveCount(2);
});

test("an unrelated manual arrival cannot replace a read quiet-hours candidate",async({page})=>{
  await page.clock.setFixedTime(new Date(2026,10,15,23));
  const state=await fixture(page,{quiet:true,filtered:true});
  const ledger=()=>page.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith("yomikura-chapter-notice-v1:"))??"")??"{}"));
  await page.goto("/updates");
  await expect.poll(async()=>(await ledger()).pending).toBe(state.start);
  state.completed=[];state.read=true;state.unrelated=true;state.start+=40000;
  await page.clock.setFixedTime(new Date(2026,10,16,8));
  await page.reload();
  await expect.poll(async()=>(await ledger()).checked).toBe(state.start);
  expect((await ledger()).pending).toBeUndefined();
  await expect(notice(page)).toHaveCount(0);
});

test("a replaced library cannot receive a delayed mark-seen action",async({page})=>{
  const state=await fixture(page,{filtered:true});
  await page.goto("/updates");
  const mark=button(page,"Mark 1 as seen");
  await expect(mark).toBeEnabled();
  state.marker="22222222-2222-4222-8222-222222222222";
  await mark.click();
  await expect(page.getByText("Could not save seen chapters.")).toBeVisible();
  expect(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes("updates-seen")))).toEqual([]);
  expect(state.mutations).toEqual([]);
});

for (const changed of ["quiet hours","privacy","scanlator"] as const) test("a second window changing "+changed+" clears a simulated standalone badge",async({page,context})=>{
  await fixture(page,{filtered:true,badge:true});
  await page.goto("/updates");
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("badge"))).toBe("1");
  const peer=await context.newPage();
  await peer.route("**/peer.html",route=>route.fulfill({contentType:"text/html",body:"<title>Storage peer</title>"}));
  await peer.goto("/peer.html");
  await peer.evaluate(changed=>{
    const saved=JSON.parse(localStorage.getItem("yomikura-settings")!);
    if(changed==="privacy")saved.state.experience.incognito=true;
    if(changed==="quiet hours")Object.assign(saved.state.experience.chapterNotices,{quietFrom:"15:00",quietUntil:"15:15"});
    if(changed==="scanlator")Object.assign(Object.values(saved.state.chapterPolicies)[0] as object,{scanlator:"Moon"});
    localStorage.setItem("yomikura-settings",JSON.stringify(saved));
  },changed);
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("badge"))).toBe("0");
  await expect(notice(page)).toHaveCount(0);
  await peer.close();
});

test("Data Saver defers checks and badge permission failure leaves manual updates usable",async({page})=>{
  const state=await fixture(page,{filtered:true,badge:true});
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"connection",{value:Object.assign(new EventTarget(),{saveData:true})});
    window.addEventListener("DOMContentLoaded",()=>{
      const installed=Object.getOwnPropertyDescriptor(navigator,"setAppBadge");
      if(installed?.configurable)Object.defineProperty(navigator,"setAppBadge",{value:async()=>{sessionStorage.setItem("denial","yes");throw Error("Denied");}});
    });
  });
  await page.goto("/updates");
  await expect(page.getByRole("article")).toBeVisible();
  const delivery=()=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes("chapter-notice-v1")));
  expect(await delivery()).toHaveLength(0);
  await page.evaluate(()=>{
    const network=(navigator as Navigator & {connection:EventTarget}).connection;
    Object.assign(network,{saveData:false});network.dispatchEvent(new Event("change"));
  });
  await expect(notice(page)).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("denial"))).toBe("yes");
  await button(page,"Refresh feed").click();
  await expect(button(page,"Refresh feed")).toBeEnabled();
  expect(state.mutations).toEqual([]);
});

test("late arrivals from the same check remain eligible after quiet hours",async({page})=>{
  await page.clock.setFixedTime(new Date(2026,10,15,23));
  const state=await fixture(page,{filtered:true,quiet:true});
  const ledger=()=>page.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith("yomikura-chapter-notice-v1:"))??"")??"{}"));
  await page.goto("/updates");
  await expect.poll(async()=>(await ledger()).candidates?.length).toBe(1);
  state.newer=true;
  await page.reload();
  await expect.poll(async()=>(await ledger()).candidates?.length).toBe(2);
  state.start+=40000;
  state.completed=[];
  await page.clock.setFixedTime(new Date(2026,10,16,8));
  await page.reload();
  await expect(notice(page)).toBeVisible();
  expect((await ledger()).candidates.map((c:{id:number})=>c.id).sort()).toEqual([1,4]);
});

test("a slow notice recheck cannot overwrite newer same-run candidates",async({page})=>{
  const data=await fixture(page,{quiet:true,filtered:true});
  await page.clock.setFixedTime(new Date(2026,10,15,23));
  const ledger=()=>page.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith("yomikura-chapter-notice-v1:"))??"")??"{}"));
  await page.goto("/updates");
  await expect.poll(async()=>(await ledger()).pending).toBe(data.start);
  let release!:()=>void,started!:()=>void;
  const blocked=new Promise<void>(resolve=>release=resolve);
  const entered=new Promise<void>(resolve=>started=resolve);
  data.beforeReply=async()=>{started();await blocked;};
  try {
    await page.reload();
    await entered;
    await page.evaluate(()=>{
      const key=Object.keys(localStorage).find(k=>k.startsWith("yomikura-chapter-notice-v1:"))!;
      const newer=JSON.parse(localStorage.getItem(key)!);
      newer.candidates.push({...newer.candidates[0],id:4});
      localStorage.setItem(key,JSON.stringify(newer));
    });
  } finally {release();}
  await page.waitForLoadState("networkidle");
  expect((await ledger()).candidates.map((c:{id:number})=>c.id)).toEqual([1,4]);
});

for (const failed of [false,true]) test("system releases and library results use verified scope, failed="+failed,async({page,context,baseURL})=>{
  await context.grantPermissions(["notifications"],{origin:baseURL});
  const state=await fixture(page,{filtered:true});
  await page.goto("/library");
  await page.evaluate(async()=>{await navigator.serviceWorker.ready});
  await page.evaluate(()=>{
    localStorage.setItem("yomikura-system-notifications-v1",JSON.stringify({enabled:true,chapters:true,libraryProgress:true,background:false,private:false}));
  });
  state.failed=failed;
  state.running=true;
  await page.addInitScript(()=>{
    // Correlate Chrome's acknowledgement with the registration list, including
    // replacements. Record only the fixed tag and event, never message content.
    const show=ServiceWorkerRegistration.prototype.showNotification;
    const close=Notification.prototype.close;
    const events:string[]=[];
    Object.assign(window,{alertEvents:events});
    ServiceWorkerRegistration.prototype.showNotification=async function(title,options){
      events.push("show "+options?.tag);
      try{await show.call(this,title,options);events.push("sent "+options?.tag)}
      catch(error){events.push("failed "+options?.tag);throw error}
    };
    Notification.prototype.close=function(){
      events.push("close "+this.tag);
      close.call(this);
    };
  });
  await page.goto("/updates");
  const alerts=()=>page.evaluate(async()=> (await (await navigator.serviceWorker.ready).getNotifications()).map(n=>[n.tag,n.body]));
  const deadline=Date.now()+10000;
  await expect.poll(()=>page.evaluate(()=>(window as any).alertEvents),{timeout:10000}).toContain("sent yomikura.library");
  await expect.poll(alerts,{timeout:Math.max(1,deadline-Date.now())}).toContainEqual(["yomikura.library","Checking your library · 0% · 0 of 1"]);
  state.running=false;
  await expect.poll(()=>page.evaluate(()=>(window as any).alertEvents.filter((event:string)=>event.endsWith("yomikura.library"))),{timeout:10000})
    .toEqual(["show yomikura.library","sent yomikura.library","close yomikura.library","show yomikura.library","sent yomikura.library"]);
  if(failed){
    await expect.poll(alerts,{timeout:10000}).toContainEqual(["yomikura.library","Your library check needs attention."]);
    expect(await alerts()).not.toContainEqual(["yomikura.library","Library check finished."]);
    return;
  }
  await expect(notice(page)).toBeVisible({timeout:10000});
  await expect.poll(alerts,{timeout:10000}).toContainEqual(["yomikura.library","Library check finished."]);
  await expect.poll(alerts).toContainEqual(["yomikura.chapters","1 new chapter in your library."]);
  expect(await alerts()).toHaveLength(2);
  await context.serviceWorkers()[0].evaluate(async()=>{
    const sw=globalThis as any;
    const [notification]=await sw.registration.getNotifications({tag:"yomikura.chapters"});
    if(!notification.actions.some((a:any)=>a.action==="seen"))throw Error("Missing seen action");
    const focus=sw.WindowClient.prototype.focus;
    sw.WindowClient.prototype.focus=async function(){return this};
    try{
      let task;
      dispatchEvent(Object.assign(new Event("notificationclick"),{notification,action:"seen",waitUntil:(p:Promise<void>)=>task=p}));
      await task;
    }finally{sw.WindowClient.prototype.focus=focus}
  });
  await expect(button(page,"Mark as seen")).toBeDisabled();
  const seen=await page.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith("yomi-updates-seen:"))!)!));
  expect(seen).toEqual([JSON.stringify([42,1,(Math.floor(state.start/1000)+2)*1000])]);
  await expect(notice(page)).toHaveCount(0);
  expect(state.mutations).toEqual([]);
});

for (const outcome of ["failed","removed","saved"]) test("server job outcome "+outcome,async({page,context,baseURL})=>{
  await context.grantPermissions(["notifications"],{origin:baseURL});
  await fixture(page);
  await page.goto("/library");
  await page.evaluate(async()=>{
    await navigator.serviceWorker.ready;
    localStorage.setItem("yomikura-system-notifications-v1",JSON.stringify({enabled:true,downloadProgress:true,background:false,private:false}));
  });
  const saved=outcome==="saved";
  let active=true,checked=false;
  await page.route("**/api/graphql",route=>{
    const {operationName,query,variables}=route.request().postDataJSON();
    const name=operationName||/\bquery\s+(\w+)/.exec(query)?.[1];
    if(name==="GetDownloadStatus")return route.fulfill({json:{data:{downloadStatus:{
      state:active?"STARTED":"STOPPED",queue:active || outcome==="failed"?[{state:active?"DOWNLOADING":"ERROR",progress:0.32,position:1,tries:0,chapter:{id:123,name:"Private"},
      manga:{id:10,title:"Hidden",thumbnailUrl:null,source:{name:"Fixture"}}}]:[]}}}});
    if(name==="GetUpdates" && variables?.filter?.id?.in?.includes(123)){
      checked=true;
      return route.fulfill({json:{data:{chapters:{nodes:[{id:123,isDownloaded:saved}]}}}});
    }
    return route.fallback();
  });
  const alerts=()=>page.evaluate(async()=> (await (await navigator.serviceWorker.ready).getNotifications()).filter(n=>n.tag==="yomikura.server").map(n=>n.body));
  await page.goto("/downloads#server");
  await expect(page.getByRole("button",{name:/^On server/})).toHaveAttribute("aria-pressed","true");
  await expect.poll(alerts,{timeout:10000}).toEqual(["Downloading on the server · 32%"]);
  active=false;
  if(outcome==="failed"){
    await expect.poll(alerts,{timeout:10000}).toEqual(["A server download needs attention."]);
    expect(checked).toBe(false);
    return;
  }
  await expect.poll(()=>checked,{timeout:10000}).toBe(true);
  await expect.poll(alerts).toEqual(saved?["Download saved on the server."]:[]);
  if(saved){
    await page.waitForTimeout(3300);
    expect(await alerts()).toEqual(["Download saved on the server."]);
  }
});

test("Updates inversion keeps filtered chapters out of the action and restores them on reset",async({page},info)=>{
  const state=await fixture(page);
  await page.goto("/updates");
  await button(page,"Select chapters").click();
  await button(page,"Load older chapters").click();
  await expect(page.getByRole("checkbox",{name:"Select Episode 1 from Title 42"})).toBeVisible();
  const check=page.getByRole("checkbox",{name:"Select Episode 3 from Title 43"});
  await check.check();
  const search=page.getByRole("searchbox",{name:"Search titles"});
  await search.fill("Title 42");
  const flip=button(page,"Invert visible");
  await flip.click();
  await expect(page.getByText(/visible selected · 1 hidden/)).toBeVisible();
  await expect(page.locator(".yomi-update-chapter-actions input:checked")).toHaveCount(2);
  await page.screenshot({path:info.outputPath("invert-updates.png"),animations:"disabled"});
  await flip.press("Control+i");
  await expect(page.locator(".yomi-update-chapter-actions input:checked")).toHaveCount(0);
  await search.fill("");
  await expect(check).toBeChecked();
  expect(state.mutations).toEqual([]);
});

for(const language of ["en","de","es","fr","it","ja","ko","pt","ru","zh"]){
  test("release filter keyboard and visible choices · "+language,async({page},info)=>{
    const copy=(await import("../../src/locales/journal/journal-"+language)).default;
    await page.setViewportSize({width:1024,height:768});
    const state=await fixture(page,{language});
    await page.goto("/updates");
    if (language === "de") {
      const banner = page.getByRole("complementary",{name:"Neue Kapitel",exact:true});
      await expect(banner).toContainText("Neue ungelesene Kapitel sind verfügbar.");
      await expect(banner.getByRole("link",{name:"Updates anzeigen"})).toBeVisible();
    }
    const trigger=page.locator("button.feed-filters");
    await trigger.press("Enter");
    const panel=page.locator(".room-release-panel");
    const group=panel.getByRole("checkbox",{name:copy.groups,exact:true});
    await expect(group).toBeVisible();
    const filter=panel.getByRole("combobox").first();
    await filter.press("Enter");
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(filter).toBeFocused();
    await expect(panel).toBeVisible();
    await button(page,"Morning · "+copy.any).press("Enter");
    await expect(button(page,"Morning · "+copy.include)).toBeVisible();
    await button(page,"Hidden · "+copy.any).click();
    await button(page,"Hidden · "+copy.include).click();
    await expect(button(page,"Hidden · "+copy.exclude)).toBeVisible();
    await group.check();
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(page.getByRole("article")).toContainText("Episode 1");
    await expect(panel).toContainText(copy.shared);
    expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    if(["de","ja","ru"].includes(language))await page.screenshot({path:info.outputPath("feed.png")});
    await group.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(panel).toHaveCount(0);
    await page.locator("button.room-scope").press("Enter");
    await expect(panel).toBeFocused();
    await expect(group).toBeChecked();
    await panel.press("Escape");
    await expect(trigger).toBeFocused();
    expect(state.mutations).toEqual([]);
  });
}


for(const [language,retry,question,warning,accept] of [
  ["en", "Retry download of Episode 3", "Retry this chapter?", "Suwayomi can resume the entire server queue when retrying. Other waiting chapters may start too.", "Retry on server"],
  ["de", "Download von Episode 3 erneut versuchen", "Dieses Kapitel erneut versuchen?", "Suwayomi kann die gesamte Serverwarteschlange fortsetzen. Auch andere Kapitel können starten.", "Auf Server wiederholen"],
  ["es", "Reintentar la descarga de Episode 3", "¿Reintentar este capítulo?", "Suwayomi puede reanudar toda la cola del servidor, incluidos otros capítulos en espera.", "Reintentar en servidor"],
  ["fr", "Relancer le téléchargement de Episode 3", "Réessayer ce chapitre ?", "Suwayomi peut relancer toute la file du serveur, y compris les autres chapitres en attente.", "Relancer sur le serveur"],
  ["it", "Riprova a scaricare Episode 3", "Riprovare questo capitolo?", "Suwayomi può riavviare tutta la coda del server, inclusi altri capitoli in attesa.", "Riprova sul server"],
  ["ja", "Episode 3のダウンロードを再試行", "この話を再試行しますか？", "Suwayomi がサーバーの待ち行列全体を再開し、他の章もダウンロードする場合があります。", "サーバーで再試行"],
  ["ko", "Episode 3 다운로드 다시 시도", "이 회차를 다시 시도할까요?", "Suwayomi가 서버 대기열 전체를 재개해 다른 챕터도 다운로드할 수 있습니다.", "서버에서 다시 시도"],
  ["pt", "Tentar baixar Episode 3 novamente", "Tentar este capítulo de novo?", "O Suwayomi pode retomar toda a fila do servidor, incluindo outros capítulos em espera.", "Repetir no servidor"],
  ["ru", "Повторить загрузку Episode 3", "Повторить загрузку главы?", "Suwayomi может запустить всю очередь, включая другие главы.", "Повторить на сервере"],
  ["zh", "重试下载Episode 3", "重试本章？", "Suwayomi 可能恢复整个服务器队列，其他等待中的章节也会开始下载。", "在服务器上重试"],
])test("server retry preserves the action and explains queue scope · "+language,async({page},info)=>{
  await page.setViewportSize({width:1024,height:768});
  const state=await fixture(page,{language});
  const writes:string[]=[];
  let tries=2;
  await page.route("**/api/graphql",async route=>{
    const req=route.request().postDataJSON();
    if(req.operationName==="GetDownloadStatus"){
      return route.fulfill({json:{data:{downloadStatus:{state:"STOPPED",queue:[{
        state:"ERROR",progress:0,position:1,tries,chapter:{id:3,name:"Episode 3"},
        manga:{id:43,title:"Title 43",thumbnailUrl:null,source:{name:"Fixture"}}
      }]}}}});
    }
    if(req.operationName==="EnqueueChapterDownload" || req.operationName==="StartDownloader")writes.push(req.operationName);
    await route.fallback();
  });
  await page.goto("/updates");
  const episode=page.getByRole("article").filter({has:page.getByRole("link",{name:"Title 43",exact:true})});
  await episode.locator("button[aria-expanded=false]").click();
  const action=button(page,retry);
  await action.press("Enter");
  const review=page.getByRole("alertdialog",{name:question,exact:true});
  await expect(review).toHaveAccessibleDescription(warning);
  await expect(review.getByRole("button",{name:accept,exact:true})).toBeVisible();
  if(["de","ja","ru"].includes(language))await page.screenshot({path:info.outputPath("retry-"+language+".png")});
  await page.keyboard.press("Escape");
  await expect(review).toHaveCount(0);
  await expect(action).toBeFocused();
  await expect(action).toHaveAttribute("aria-busy","false");
  await action.press("Enter");
  await expect(review).toBeVisible();
  tries++;
  await review.getByRole("button",{name:accept,exact:true}).press("Enter");
  await expect(action).toHaveAttribute("aria-busy","false");
  await expect(page.locator(".yomi-toast[role=alert]")).toBeVisible();
  await expect(action).toBeFocused();
  expect(writes).toEqual([]);
  expect(state.mutations).toEqual([]);
});

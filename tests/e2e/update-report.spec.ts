import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { desktopPreview } from "./fixtures/desktopPreview";

const server="http://127.0.0.1:45676";
const marker="11111111-1111-4111-8111-111111111111";
const books=["The Paper Garden","Moonlit Courier","The Night Archive","The Night Archive"];
const button=(page:Page,name:string)=>page.getByRole("button",{name,exact:true});
const report=(page:Page)=>page.locator(".yomi-updates > .update-report");

async function fixture(page:Page, {desktop=false,incognito=false,language="en"}={}) {
  if(desktop)await desktopPreview(page,1024,768,"light");
  else await page.setViewportSize({width:1440,height:900});
  await page.addInitScript(({server,marker,incognito,language,desktop})=>{
    localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({[server]:{marker}}));
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      activeProfileId:"reading",profiles:[{id:"reading",url:server,name:"Reading"}],
      serverBaseUrl:server,mockMode:false,connectionStatus:"connected",language,
      themeMode:desktop?"light":"dark",colorPalette:desktop?"forest":"ember",
      experience:{incognito,chapterNotices:{enabled:false},notifications:{enabled:false}},
    }}));
  },{server,marker,incognito,language,desktop});
  const state={start:Date.now()-60000,marker,running:false,requests:0,writes:[] as number[],
    edition:"/book/",response:undefined as Promise<void>|undefined,
    other:[] as string[], listed:true, invalid:false, unconfirmed:0, paused:false, gate:undefined as Promise<void>|undefined,
    outcomes:["FAILED","COMPLETE","FAILED","FAILED"]};
  await page.route("**/api/graphql",async route=>{
    if(new URL(route.request().url()).origin!==server)return route.abort();
    const {operationName:name,variables={},query}=route.request().postDataJSON();
    const send=(data:unknown)=>route.fulfill({json:{data}});
    const jobsInfo={isRunning:state.running,totalJobs:state.outcomes.length,finishedJobs:state.running?1:state.outcomes.length,skippedMangasCount:2};
    if(name==="YomikuraLibraryIdentity")return send({metas:{nodes:[{key:"yomikura.library.identity.v1",value:state.marker}]}});
    if(name==="GetLibraryUpdateStatus")return send({lastUpdateTimestamp:{timestamp:String(state.start)},libraryUpdateStatus:{jobsInfo}});
    if(name==="GetLibraryUpdateResults"){
      state.requests++;
      const mangaUpdates=state.outcomes.map((status,i)=>({status,manga:{id:11+i,title:books[i]??"Book "+i}}));
      if(state.invalid)mangaUpdates.pop();
      return send({libraryUpdateStatus:{jobsInfo,mangaUpdates}});
    }
    if(name==="GetFailedEditions"){
      if(state.gate){state.paused=true;await state.gate}
      const nodes=state.listed?variables.ids.map((id:number)=>({
        id,title:books[id-11]??"Book "+(id-11),sourceId:String(id),source:{name:id===11?"Lantern Press":id===13?"Eclipse":"Morning Star"},
        url:state.edition+id
      })):[];
      return send({mangas:{nodes}});
    }
    if(name==="RefreshMigrationTarget"){
      const {id}=variables.input;
      expect(variables.input).toEqual({id,fetchManga:true,fetchChapters:true});
      state.writes.push(id);
      if(state.response)await state.response;
      return send({fetchMangaAndChapters:{manga:{id:state.unconfirmed===id?999:id},chapters:[]}});
    }
    if(/\bmutation\b/.test(query)) state.other.push(name);
    if(name==="GetUpdates")return send({chapters:{nodes:[],pageInfo:{hasNextPage:false}}});
    const method=(mockSdk as unknown as Record<string,(args:unknown)=>Promise<unknown>>)[name];
    return send(method?await method(variables):{__typename:"Query"});
  });
  return state;
}

for(const desktop of [false,true])test("verified check and title retry in Updates and Activity, desktop="+desktop,async({page},info)=>{
  const state=await fixture(page,{desktop});
  await page.goto("/updates");
  const panel=report(page);
  await expect(panel.locator("summary")).toContainText("1 successful · 3 failed · 2 skipped");
  await panel.locator("summary").press("Enter");
  await expect(panel.getByRole("link")).toHaveCount(3);
  await expect(panel.getByRole("link",{name:/The Paper Garden/})).toHaveAttribute("href","/manga/11");
  await expect(panel.getByText(books[1])).toHaveCount(0);
  await expect(panel.getByRole("button",{name:/The Night Archive · Eclipse/})).toHaveCount(1);
  await expect(panel.getByRole("button",{name:/The Night Archive · Morning Star/})).toHaveCount(1);
  await page.screenshot({path:info.outputPath("updates.png"),animations:"disabled"});
  await button(page,"Activity").first().click();
  const modal=page.getByRole("dialog",{name:"Activity"});
  await modal.locator(".update-report summary").click();
  await expect(modal.locator(".update-report li")).toHaveCount(3);
  await page.screenshot({path:info.outputPath("activity.png"),animations:"disabled"});
  await modal.getByRole("button",{name:"Retry · "+books[0]+" · Lantern Press"}).press("Enter");
  await expect(modal.getByText("Refreshed on retry")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel.getByText("Refreshed on retry")).toBeVisible();
  await button(page,"Retry failed books (2)").click();
  await expect(panel.getByText("Refreshed on retry")).toHaveCount(3);
  expect(state.writes).toEqual([11,13,14]);
  expect(state.other).toEqual([]);
});

test("an unconfirmed refresh stops a batch and keeps remaining books actionable",async({page})=>{
  const state=await fixture(page);
  state.unconfirmed=11;
  await page.goto("/updates");
  await report(page).locator("summary").click();
  await button(page,"Retry failed books (3)").click();
  await expect(page.getByText(/Refresh unconfirmed/)).toBeVisible();
  expect(state.writes).toEqual([13,11]);
  await expect(button(page,"Retry failed books (2)")).toBeEnabled();
  state.unconfirmed=0;
  await button(page,"Retry failed books (2)").click();
  await expect(page.getByText("Refreshed on retry")).toHaveCount(3);
  expect(state.writes).toEqual([13,11,11,14]);
});

for(const change of ["running","later","replacement","missing","changed"])test("retry refuses a stale selection "+change,async({page})=>{
  const state=await fixture(page);
  await page.goto("/updates");
  await report(page).locator("summary").click();
  await expect(report(page).locator("li")).toHaveCount(3);
  if(change==="later")state.start+=5000;
  if(change==="running")state.running=true;
  if(change==="replacement")state.marker="22222222-2222-4222-8222-222222222222";
  if(change==="missing")state.listed=false;
  if(change==="changed")state.outcomes[0]="COMPLETE";
  await button(page,"Retry · "+books[0]+" · Lantern Press").click();
  await expect.poll(async()=>await report(page).count()===0 ||
    await page.getByText(/verify the last check|Refresh unconfirmed/).count()>0).toBe(true);
  expect(state.writes).toEqual([]);
  expect(state.other).toEqual([]);
});

test("Incognito hides the report even when the server has failures",async({page})=>{
  const state=await fixture(page,{incognito:true});
  await page.goto("/updates");
  await expect(button(page,"Check for updates")).toBeEnabled();
  await button(page,"Activity").first().click();
  await expect(page.getByRole("dialog",{name:"Activity"})).toBeVisible();
  await expect(page.locator(".update-report")).toHaveCount(0);
  expect(state.requests).toBe(0);
});

test("an incomplete report can be rechecked without running a new library update",async({page})=>{
  const state=await fixture(page);
  state.invalid=true;
  await page.goto("/updates");
  await expect(page.getByText(/verify the last check/)).toBeVisible();
  state.invalid=false;
  await page.getByRole("status").filter({hasText:/verify the last check/}).getByRole("button").click();
  await expect(report(page)).toBeVisible();
  expect(state.other).toEqual([]);
  expect(state.writes).toEqual([]);
});

const retryPaper=(page:Page)=>button(page,"Retry · The Paper Garden · Lantern Press");
async function openCheck(page:Page) {
  const state=await fixture(page);
  await page.goto("/updates");
  await report(page).locator("summary").click();
  await expect(retryPaper(page)).toBeEnabled();
  return state;
}

test("competing tabs never queue an automatic retry and the active row retains focus",async({page,context})=>{
  const state=await openCheck(page);
  const second=await context.newPage();
  const peer=await openCheck(second);
  let resume!:()=>void;
  state.response=new Promise<void>(resolve=>{resume=resolve});
  try {
    await retryPaper(page).press("Enter");
    await expect.poll(()=>state.writes).toEqual([11]);
    await retryPaper(second).click();
    await expect(second.getByText(/Another window/)).toBeVisible();
    expect(peer.writes).toEqual([]);
  } finally {resume()}
  await expect(page.getByText("Refreshed on retry")).toBeVisible();
  await expect(button(page,"Refreshed on retry · The Paper Garden · Lantern Press")).toBeFocused();
  expect(peer.writes).toEqual([]);
});

for(const change of ["library","check"])test("a late refresh reply cannot confirm a different "+change,async({page})=>{
  const state=await openCheck(page);
  let release!:()=>void;
  state.response=new Promise<void>(resolve=>{release=resolve});
  await button(page,"Retry failed books (3)").click();
  await expect.poll(()=>state.writes).toEqual([13]);
  if(change==="library")state.marker="33333333-3333-4333-8333-333333333333";
  else state.start+=5000;
  release();
  await expect.poll(async()=>await report(page).count()===0 ||
    await page.getByText(/Refresh unconfirmed|verify the last check/).count()>0 ||
    await report(page).locator("summary").evaluate(el=>!el.parentElement?.hasAttribute("open"))).toBe(true);
  await expect(page.getByText("Refreshed on retry")).toHaveCount(0);
  expect(state.writes).toEqual([13]);
});

test("a successful retry survives rechecking the same run and is excluded from the next batch",async({page})=>{
  const state=await openCheck(page);
  await retryPaper(page).click();
  await expect(page.getByText("Refreshed on retry")).toBeVisible();
  state.invalid=true;
  await button(page,"Retry failed books (2)").click();
  const alert=report(page).getByRole("alert");
  await expect(alert).toBeVisible();
  state.invalid=false;
  await alert.getByRole("button").click();
  await expect(page.getByText("Refreshed on retry")).toBeVisible();
  await button(page,"Retry failed books (2)").click();
  await expect(page.getByText("Refreshed on retry")).toHaveCount(3);
  expect(state.writes).toEqual([11,13,14]);
});

test("a same-title replacement edition cannot inherit a retry",async({page})=>{
  const state=await openCheck(page);
  state.edition="/replacement/";
  await retryPaper(page).click();
  await expect(page.getByText(/Refresh unconfirmed/)).toBeVisible();
  expect(state.writes).toEqual([]);
});

test("switching to Incognito cancels a pending edition lookup before any mutation",async({page})=>{
  const state=await openCheck(page);
  let release!:()=>void;
  state.gate=new Promise<void>(resolve=>{release=resolve});
  await retryPaper(page).click();
  await expect.poll(()=>state.paused).toBe(true);
  await page.locator(".yomi-incognito-switch:visible").first().click();
  await expect(report(page)).toHaveCount(0);
  release();
  await page.locator(".yomi-incognito-switch:visible").first().click();
  await expect(report(page)).toBeVisible();
  expect(state.writes).toEqual([]);
});

test("a second report page does not forget successful retries on the first",async({page})=>{
  const state=await fixture(page);
  state.outcomes=Array(21).fill("FAILED");
  await page.goto("/updates");
  const panel=report(page);
  await panel.locator("summary").click();
  const next=panel.getByRole("button",{name:"Next",exact:true});
  await expect(panel.locator("li")).toHaveCount(20);
  await next.click();
  await expect(panel.locator("li")).toHaveCount(1);
  await panel.getByRole("button",{name:/Retry · Book 20/}).click();
  await expect(panel.getByText("Refreshed on retry")).toBeVisible();
  await panel.getByRole("button",{name:"Prev",exact:true}).click();
  await expect(panel.locator("li")).toHaveCount(20);
  await button(page,"Retry failed books (20)").click();
  await expect(panel.getByText("Refreshed on retry")).toHaveCount(20,{timeout:20000});
  await expect(panel.locator("summary [aria-label='Refreshed on retry']")).toHaveCount(1);
  expect(state.writes.length).toBe(21);
  expect(new Set(state.writes).size).toBe(21);
});

test("a second report surface shares a pending refresh",async({page})=>{
  const state=await openCheck(page);
  let release!:()=>void;
  state.response=new Promise<void>(resolve=>{release=resolve});
  try {
    await retryPaper(page).click();
    await expect.poll(()=>state.writes).toEqual([11]);
    await button(page,"Activity").first().click();
    const modal=page.getByRole("dialog",{name:"Activity"});
    await modal.locator(".update-report summary").click();
    await expect(modal.getByRole("button",{name:/Retry · The Paper Garden/})).toBeDisabled();
  } finally {release()}
  await expect(page.getByRole("dialog").getByText("Refreshed on retry")).toBeVisible();
  expect(state.writes).toEqual([11]);
});

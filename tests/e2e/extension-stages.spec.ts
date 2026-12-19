import {expect,test,type Page} from "@playwright/test";
import {installTrackerFixture,trackerFixture} from "./fixtures/tracking";

test.use({serviceWorkers:"block"});
const deferred=()=>{
  let release!:()=>void;
  const wait=new Promise<void>(resolve=>{release=resolve});
  return {wait,release};
};

async function fixture(page:Page, listed=true) {
  await installTrackerFixture(page,[trackerFixture()]);
  const items=["Autumn","Winter"].map((name,index)=>({
    pkgName:"fixture."+index,name,lang:"en",isInstalled:true,hasUpdate:true,isNsfw:false,
    isObsolete:false,contentWarning:"SAFE",iconUrl:"",versionName:"1.0",versionCodeLong:"1",
    extensionStore:{name:"Demo studio",indexUrl:"https://example.invalid/fixture.json"},
  }));
  if(!listed)items.forEach(item=>{item.hasUpdate=false});
  const calls:string[]=[];
  const update=deferred(),verify=deferred(),second=deferred();
  await page.route("**/api/graphql",async route=>{
    const {operationName:name,variables}=route.request().postDataJSON();
    let data:unknown;
    if(name==="GetExtensionStores")data={extensionStores:{nodes:listed?[{name:"Demo studio",indexUrl:"https://example.invalid/fixture.json"}]:[],totalCount:listed?1:0}};
    else if(name==="GetExtensions")data={extensions:{nodes:items,totalCount:items.length,pageInfo:{hasNextPage:false,endCursor:null}}};
    else if(name==="FetchExtensionCatalog")data={fetchExtensions:{extensions:items.map(({pkgName})=>({pkgName}))}};
    else if(name==="GetExtensionState"){
      const extension=items.find(i=>i.pkgName===variables.pkgName)!;
      if(!extension.hasUpdate && extension===items[0])await verify.wait;
      data={extension};
    }else if(name==="ToggleExtensionInstall"){
      const item=items.find(i=>i.pkgName===variables.input.id)!;
      calls.push(item.name);
      await (item===items[0]?update:second).wait;
      Object.assign(item,{versionName:"1.1",versionCodeLong:"2",hasUpdate:false});
      data={updateExtension:{extension:item}};
    }else return route.fallback();
    await route.fulfill({json:{data}});
  });
  return {calls,update,verify,second,release:()=>{update.release();verify.release();second.release()}};
}

for(const reduced of [false,true])test("source progress is measured by verification, motion reduced "+reduced,async({page},info)=>{
  const state=await fixture(page);
  await page.setViewportSize(reduced?{width:1024,height:768}:{width:1440,height:900});
  await page.emulateMedia({reducedMotion:reduced?"reduce":"no-preference"});
  const badge=page.locator('[data-nav-destination="discover"] .extension-count:visible');
  const card=(name:string)=>page.locator(".extension-catalog .yomi-catalog-item").filter({hasText:name});
  try{
    await page.goto("/browse/extensions?view=updates");
    await expect(page.getByRole("status",{name:"Extension updates",exact:true})).toHaveCount(0);
    await expect(badge).toHaveText("2");
    await page.getByRole("button",{name:"Update all (2)",exact:true}).click();
    await expect(card("Autumn")).toContainText("Updating");
    await expect(card("Winter")).toContainText("Queued");
    await expect(page.locator(".extension-emblem svg.animate-spin")).toHaveCount(1);
    const ring=card("Autumn").locator("svg.animate-spin");
    await expect(ring).toHaveCSS("animation-name",reduced?"none":"extension-orbit");
    await expect(badge).toHaveText("2");
    await page.screenshot({path:info.outputPath("updating.png")});
    state.update.release();
    await expect(card("Autumn")).toContainText("Verifying change");
    await expect(badge).toHaveText("2");
    expect(state.calls).toEqual(["Autumn"]);
    state.verify.release();
    await expect(card("Winter")).toContainText("Updating");
    await expect(badge).toHaveText("1");
    await expect(page.getByRole("button",{name:"Updates (1)",exact:true})).toBeVisible();
    await expect(card("Autumn")).toHaveCount(0);
    await page.screenshot({path:info.outputPath("next-source.png")});
    state.second.release();
    await expect(badge).toHaveCount(0);
    await expect(page.getByRole("heading",{name:"Extensions are up to date"})).toBeVisible();
    await expect(page.locator(".extension-ready [data-pose]")).toBeVisible();
    await page.screenshot({path:info.outputPath("updated.png"),animations:"disabled"});
    expect(state.calls).toEqual(["Autumn","Winter"]);
  }finally{state.release()}
});

test("a catalog with no configured store never claims it is up to date",async({page})=>{
  const state=await fixture(page,false);
  await page.goto("/extensions?view=updates");
  await expect(page.getByRole("button",{name:"Installed (2)"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Extensions are up to date"})).toHaveCount(0);
  await expect(page.getByText("No extensions match your filters.")).toBeVisible();
  expect(state.calls).toEqual([]);
});

test("stop after current finishes verification and leaves the other package pending",async({page})=>{
  const state=await fixture(page);
  try{
    await page.goto("/extensions?view=updates");
    await page.getByRole("button",{name:"Update all (2)"}).click();
    await expect(page.locator(".extension-stage").first()).toHaveText("Updating");
    await page.getByRole("button",{name:"Stop after this extension"}).press("Enter");
    await expect(page.getByRole("button",{name:"Stopping after this extension"})).toHaveAttribute("aria-disabled","true");
    state.update.release();
    await expect(page.locator(".extension-stage").first()).toHaveText("Verifying change");
    state.verify.release();
    await expect(page.getByText("Update run stopped")).toBeVisible();
    await expect(page.getByText(/1 left untouched/)).toBeVisible();
    await expect(page.getByRole("button",{name:"Update Winter"})).toBeEnabled();
    expect(state.calls).toEqual(["Autumn"]);
  }finally{state.release()}
});

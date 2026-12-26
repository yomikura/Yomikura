import { desktopPreview } from "./fixtures/desktopPreview";
import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chooseOption } from "./fixtures/themedSelect";

const backend = "http://127.0.0.1:45678";

async function historyFixture(page: Page, themeMode = "dark", language = "en") {
  const writes: string[] = [];
  await page.addInitScript(({serverBaseUrl,themeMode,language}) => localStorage.setItem("yomikura-settings", JSON.stringify({ state: { serverBaseUrl, themeMode, language, connectionStatus: "connected", mockMode: false }, version: 0 })), {serverBaseUrl:backend,themeMode,language});
  await page.route("**/api/graphql", async (route) => {
    if (new URL(route.request().url()).origin !== backend) return route.abort("connectionrefused");
    const { query, variables, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    if (query.trim().startsWith("mutation")) writes.push(name);
    const chapter = (id: number, mangaId: number, title: string, isRead: boolean) => ({
      id, mangaId, name: "Chapter 2", chapterNumber: 2, isRead, isBookmarked: true, pageCount: 10, lastPageRead: 3,
      sourceOrder: 2, lastReadAt: String(Date.now() - id), manga: { id: mangaId, title, thumbnailUrl: "/placeholder-cover.svg" },
    });
    const saved = chapter(51, 10002, "Saved comic", true);
    const visiting = chapter(61, 10003, "Visiting comic", false);
    let data: unknown;
    if (name === "GetHistory") data = { chapters: { pageInfo: { hasNextPage: false }, nodes: [saved, visiting] } };
    else if (name === "GetLibrary") data = { mangas: { totalCount: 1, pageInfo: { hasNextPage: false }, nodes: [{ ...saved.manga, unreadCount: 0 }] } };
    else if (name === "GetReadingChapters") data = { chapters: { totalCount: 1, pageInfo: { hasNextPage: false }, nodes: [saved] } };
    else {
      const handler = (mockSdk as unknown as Record<string, (variables: unknown) => Promise<unknown>>)[name];
      data = handler ? await handler(variables) : { __typename: "Query" };
    }
    await route.fulfill({ json: { data } });
  });
  await page.goto("/history");
  return writes;
}

test("library membership combines with chapter state and keeps the outside-library heart", async ({ page }) => {
  const writes = await historyFixture(page);
  const rows = page.locator(".yomi-history-row");
  const membership = page.getByRole("combobox", { name: "Library membership" });
  await expect(rows).toHaveCount(2);
  await expect(rows.getByRole("button", { name: "Add Visiting comic to library" })).toBeVisible();
  await chooseOption(membership, "library");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Saved comic");
  await page.getByRole("button", { name: "In progress", exact: true }).click();
  await expect(rows).toHaveCount(0);
  await chooseOption(membership, "outside");
  await expect(rows).toHaveCount(1);
  await expect(rows.getByRole("button", { name: "Add Visiting comic to library" })).toBeVisible();
  expect(writes).toEqual([]);
});

test("history menu keyboard restores focus, confirms reset separately, and can reopen the last chapter", async ({ page }) => {
  const writes = await historyFixture(page);
  const trigger = page.getByRole("button", { name: "History actions for Saved comic" });
  const menu = page.getByRole("menu", { name: "History actions for Saved comic" });
  await page.getByRole("button", { name: "Open next chapter after Chapter 2" }).first().click();
  await expect(page.getByText("No next chapter matches this title's order and filters.")).toBeVisible();
  await expect(page).toHaveURL(/\/history$/);
  await trigger.press("ArrowDown");
  const reread = menu.getByRole("menuitem", { name: "Read again" });
  await expect(reread).toBeFocused();
  await reread.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await reread.press("End");
  const reset = menu.getByRole("menuitem", { name: "Reset chapter progress" });
  await expect(reset).toBeFocused();
  await reset.press("Enter");
  const confirmation = page.getByRole("alertdialog", { name: "Reset reading progress?" });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  expect(writes).toEqual([]);
  await trigger.press("Enter");
  await reread.press("Enter");
  await expect(page).toHaveURL(/\/reader\/51$/);
});

test("translated History keeps membership and search together when filters wrap",async({page})=>{
  await page.setViewportSize({width:1024,height:768});
  await page.route("**/api/graphql",route=>route.abort());
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
    mockMode:true,connectionStatus:"connected",language:"de",serverBaseUrl:"http://127.0.0.1:4567"
  }})));
  await page.goto("/history");
  const tools=page.locator(".journal-tools");
  const membership=tools.getByRole("combobox",{name:"Bibliotheksstatus"});
  const search=tools.getByRole("searchbox");
  await expect(membership).toContainText("Alle Titel");
  await expect(tools.getByRole("button",{name:"Angefangen"})).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  const box=await membership.boundingBox();
  const field=await search.boundingBox();
  expect(Math.abs(box!.y+box!.height/2-field!.y-field!.height/2)).toBeLessThan(3);
  expect(field!.width).toBeGreaterThan(120);
  expect(field!.x+field!.width).toBeLessThanOrEqual(1024);
  await membership.focus();
  await page.keyboard.press("Tab");
  await expect(search).toBeFocused();
});

for (const theme of ["light","dark"]) {
  test("year in review groups chapter visits without changing History in "+theme,async({page},info)=>{
    await page.setViewportSize(theme==="light"?{width:1024,height:768}:{width:1440,height:900});
    await page.addInitScript(()=>{
      localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({"http://127.0.0.1:45678":{marker:"11111111-1111-4111-8111-111111111111"}}));
    });
    const writes=await historyFixture(page,theme);
    let reads=0;
    await page.route("**/api/graphql",async route=>{
      const request=route.request().postDataJSON();
      if(request.operationName!=="GetHistory")return route.fallback();
      reads++;
      const names=["Glass Harbor","The Lantern Keeper","A Garden of Clouds"];
      const nodes=[2,5,1,4,7,3,9,6,1,7,5,3,1].flatMap((n,m)=>Array.from({length:n},(_,i)=>{
        const id=1000+10*m+i;
        const mangaId=10+(i%3);
        return {id,mangaId,name:"Chapter "+id,chapterNumber:id,isRead:true,pageCount:10,lastPageRead:9,
          lastReadAt:String(new Date(m===12?2023:2024,m%12,i+1,12).getTime()),
          manga:{id:mangaId,title:names[i%3],thumbnailUrl:"/placeholder-cover.svg"}};
      }));
      return route.fulfill({json:{data:{chapters:{nodes,pageInfo:{hasNextPage:false}}}}});
    });
    await page.reload();
    const trigger=page.getByRole("button",{name:"Year in review"});
    await trigger.press("Enter");
    const review=page.getByRole("dialog",{name:"Year in review"});
    await expect(review.locator("dd")).toHaveText(["3","53","53"]);
    await expect(review.locator(".year-picker strong")).toHaveText("2024");
    await expect(review.locator("ol li")).toHaveCount(3);
    await expect(review.getByRole("button",{name:"July · 9"})).toBeEnabled();
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:info.outputPath("reading-year-"+theme+".png"),animations:"disabled"});
    await review.getByRole("button",{name:"July · 9"}).press("Space");
    await expect(review.locator("dd")).toHaveText(["3","9","9"]);
    const clear=review.getByRole("button",{name:"Clear filters"});
    await clear.press("Enter");
    await expect(review.getByRole("button",{name:"July · 9"})).toBeFocused();
    const previous=review.getByRole("button",{name:"Previous year"});
    await previous.press("Enter");
    await expect(previous).toBeFocused();
    await expect(previous).toBeDisabled();
    await expect(review.locator("dd")).toHaveText(["1","1","1"]);
    await expect(review.getByRole("button",{name:"Clear filters"})).toHaveCount(0);
    await review.getByRole("button",{name:"Next year"}).press("Enter");
    await expect(review.locator("dd")).toHaveText(["3","53","53"]);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(page.locator(".yomi-history-row")).toHaveCount(3);
    expect(reads).toBe(1);
    expect(writes).toEqual([]);
  });
}

test("reading year stays local, follows the privacy curtain and is unavailable in Incognito",async({page})=>{
  await page.route("**/api/graphql",route=>route.abort());
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
    mockMode:true,experience:{privacyCurtain:true},connectionStatus:"connected",serverBaseUrl:"http://127.0.0.1:4567"
  }})));
  await page.goto("/history");
  const open=page.getByRole("button",{name:"Year in review"});
  await open.press("Enter");
  const year=page.getByRole("dialog",{name:"Year in review"});
  await expect(year).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new Event("blur")));
  await expect(page.locator(".yomi-privacy-curtain")).toBeVisible();
  await expect(page.locator(".reading-year")).toBeHidden();
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(year).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await page.locator(".yomi-incognito-switch:visible").first().click();
  await expect(open).toHaveCount(0);
});

test("a partial reading year identifies missing entries and never crawls older pages",async({page})=>{
  await page.addInitScript(()=>{
    localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({"http://127.0.0.1:45678":{marker:"11111111-1111-4111-8111-111111111111"}}));
  });
  const writes=await historyFixture(page);
  let reads=0;
  await page.route("**/api/graphql",async route=>{
    const request=route.request().postDataJSON();
    if(request.operationName!=="GetHistory")return route.fallback();
    reads++;
    const nodes=Array.from({length:40},(_,id)=>({
      id:id+1,mangaId:id+1,name:"Issue",chapterNumber:1,isRead:false,pageCount:9,lastPageRead:2,
      lastReadAt:String(new Date(2024,0,1,12).getTime()),
      manga:{id:id+1,title:"Sample "+id,thumbnailUrl:"/placeholder-cover.svg"},
    }));
    return route.fulfill({json:{data:{chapters:{nodes,pageInfo:{hasNextPage:true,endCursor:"older"}}}}});
  });
  await page.reload();
  await page.getByRole("button",{name:"Year in review"}).press("Enter");
  const dialog=page.getByRole("dialog",{name:"Year in review"});
  await expect(dialog.getByRole("status")).toContainText("Some history is missing");
  await expect(dialog.locator("dd")).toHaveText(["40","40","1"]);
  await dialog.getByRole("button",{name:"January · 40"}).press("Enter");
  await page.keyboard.press("Escape");
  expect(reads).toBe(1);
  expect(writes).toEqual([]);
});

for (const fault of ["delay","read","open"] as const) {
  test("hidden titles stay out of History and year review during local "+fault,async({page})=>{
    await page.addInitScript(({backend,fault})=>{
      const marker="11111111-1111-4111-8111-111111111111";
      localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({[backend]:{marker}}));
      const open=indexedDB.open.bind(indexedDB);
      let blocked=true;
      const pending: Array<()=>void>=[];
      window.addEventListener("allow-history",()=>{
        blocked=false;
        pending.splice(0).forEach(f=>f());
      });
      // Stand in only for local storage. Server history still loads normally.
      if (fault==="open") indexedDB.open=(name,version)=>{
        if (blocked && name==="yomikura-offline") throw new Error("Storage unavailable");
        return open(name,version);
      };
      const getAll=IDBObjectStore.prototype.getAll;
      IDBObjectStore.prototype.getAll=function(...args){
        if(this.name!=="reading-history")return getAll.apply(this,args);
        if(blocked && fault==="read")throw new Error("Local history unavailable");
        const record={historyKey:"hidden",serverBaseUrl:backend,libraryId:marker,mangaId:10002,
          mangaTitle:"Saved comic",isDemo:false,chapterId:51,isHidden:true,hideMangaBefore:Date.now()+60000,readAt:Date.now()+60000};
        const result={result:[record],onsuccess:null as null|(()=>void)};
        const finish=()=>result.onsuccess?.();
        if (blocked && fault==="delay") pending.push(finish);else queueMicrotask(finish);
        return result as unknown as IDBRequest<any[]>;
      };
      new MutationObserver(()=>{
        if(document.querySelector(".yomi-history-row,.reading-year") && document.body.innerText.includes("Saved comic"))
          document.documentElement.dataset.exposed="yes";
      }).observe(document,{subtree:true,childList:true});
    },{backend,fault});
    const server=page.waitForResponse(r=>r.url().endsWith("/api/graphql") && r.request().method()==="POST" && r.request().postDataJSON().operationName==="GetHistory");
    const writes=await historyFixture(page);
    await server;
    const year=page.getByRole("button",{name:"Year in review"});
    if(fault!=="delay")await expect(page.getByText(/History is paused/)).toBeVisible();
    await expect(year).toHaveCount(0);
    await expect(page.locator(".yomi-history-row")).toHaveCount(0);
    await page.evaluate(()=>window.dispatchEvent(new Event("allow-history")));
    if(fault!=="delay")await page.getByRole("button",{name:"Retry",exact:true}).click();
    await expect(page.locator(".yomi-history-row")).toHaveCount(1);
    await year.press("Enter");
    const review=page.getByRole("dialog",{name:"Year in review"});
    await expect(review).toContainText("Visiting comic");
    await expect(review).not.toContainText("Saved comic");
    await expect(review.locator("dd")).toHaveText(["1","1","1"]);
    expect(await page.locator("html").getAttribute("data-exposed")).toBeNull();
    expect(writes).toEqual([]);
  });
}

for (const language of ["en","de","es","fr","it","ja","ko","pt","ru","zh"]) {
  test("history keeps removal and reset distinct in "+language, async ({page},info) => {
    const copy: typeof import("../../src/locales/journal/journal-en").default =
      (await import("../../src/locales/journal/journal-"+language)).default;
    await page.setViewportSize({width:1024,height:768});
    if (language==="de") await page.addInitScript(()=>{
      document.addEventListener("readystatechange",()=>{document.documentElement.dir="rtl"},{once:true});
    });
    const writes = await historyFixture(page,"dark",language);
    const title = "Saved comic";
    const trigger = page.getByRole("button",{name:copy.actions.replace("{title}",title),exact:true});
    await trigger.press("ArrowDown");
    const menu = page.getByRole("menu",{name:copy.actions.replace("{title}",title)});
    await expect(menu.getByRole("menuitem",{name:copy.details,exact:true})).toBeVisible();
    await page.keyboard.press("End");
    const reset = menu.getByRole("menuitem",{name:copy.resetAction,exact:true});
    await expect(reset).toBeFocused();
    await expect(reset).toBeInViewport({ratio:1});
    if (language === "de") {
      await expect(page.locator("html")).toHaveAttribute("dir","rtl");
      await expect(reset).toHaveCSS("text-align", "start");
      await expect(page.locator(".journal-art strong")).toHaveCSS("direction","ltr");
    }
    expect(await reset.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    if (["de","ru","ja"].includes(language)) await page.screenshot({path:info.outputPath("menu-"+language+".png")});
    await reset.press("Enter");
    const dialog = page.getByRole("alertdialog",{name:copy.resetQuestion,exact:true});
    await expect(dialog.getByRole("heading")).toHaveCSS("direction","ltr");
    await expect(dialog).toContainText(copy.resetDetail.replace("{chapter}", "Chapter 2"));
    await expect(dialog.getByRole("button").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    const remove=page.getByRole("button",{name:copy.hideNamed.replace("{title}",title),exact:true});
    await remove.press("Enter");
    const hiding=page.getByRole("alertdialog",{name:copy.hideQuestion,exact:true});
    await expect(hiding).toContainText(copy.hideDetail.replace("{title}",title));
    await expect(hiding.getByRole("button",{name:copy.remove,exact:true})).toBeVisible();
    await expect(hiding.getByRole("button").first()).toBeFocused();
    if (["de","ru","ja"].includes(language)) await page.screenshot({path:info.outputPath("remove-"+language+".png")});
    await page.keyboard.press("Escape");
    await expect(remove).toBeFocused();
    await expect(page.locator(".yomi-history-row")).toHaveCount(2);
    expect(writes).toEqual([]);
  });
}

test.describe("history language recovery", () => {
  test.use({ serviceWorkers: "block" });
  for (const desktop of [false, true]) for (const missing of [false, true]) {
    test('History protects request details · desktop ' + desktop + ' · missing dictionaries ' + missing, async ({ page }, info) => {
      if (desktop) await desktopPreview(page, 1024, 768, "light", "de");
      const blocked = new Set<string>();
      const essentials: string[] = [];
      page.on("request", request => {
        if (request.url().includes("/readingEssentials-") && !request.serviceWorker()) essentials.push(request.url());
      });
      if (missing) await page.route(/\/reading-(de|en)-[^/]+\.js$/, route => {
        blocked.add(route.request().url().includes("/reading-de-") ? "de" : "en");
        return route.abort("failed");
      });
      const writes = await historyFixture(page, desktop ? "light" : "dark", "de");
      let denied = true, requests = 0;
      await page.route("**/api/graphql", async route => {
        if (route.request().postDataJSON().operationName === "GetReadingChapters") {
          requests++;
          if (denied) return route.fulfill({ json: { errors: [{ message: "HTTP 429 private-history-path user@example.invalid" }] } });
        }
        await route.fallback();
      });
      const action = page.getByRole("button", { name: /Kapitel nach .*Chapter 2.* öffnen|Open next chapter after Chapter 2/ }).first();
      await action.press("Enter");
      await expect(page.getByText(missing ? "Too many requests. Try again later." :
        "Zu viele Anfragen. Warte kurz und versuche es erneut.", { exact: true })).toBeVisible();
      await expect(page.locator("body")).not.toContainText(/private-history-path|user@example|request_limit/);
      expect(requests).toBe(1);
      await expect(page).toHaveURL(/\/history$/);
      expect(essentials).toHaveLength(missing ? 1 : 0);
      if (missing) {
        expect(blocked).toEqual(new Set(["de", "en"]));
        await expect(page.getByText("Year in review", { exact: true })).toBeVisible();
        await expect(page.getByText("Continue reading", { exact: true }).first()).toBeVisible();
        await expect(page.getByText("2 comics recently read", { exact: true })).toBeVisible();
        await expect(page.locator("body")).not.toContainText(/\b[a-z]+_[a-z_]+\b/i);
      }
      await page.screenshot({ path: info.outputPath("history.png") });
      denied = false;
      await action.press("Enter");
      await expect.poll(() => requests).toBe(2);
      await expect(action).toBeEnabled();
      expect(writes).toEqual([]);
    });
  }
});

import { desktopPreview } from "./fixtures/desktopPreview";
import { chromium, expect, test } from "@playwright/test";
import { mkdir, mkdtemp } from "node:fs/promises";
import { join } from "node:path";
test.use({ serviceWorkers: "block" });

test("an HTTP-success error page is never retained as a complete offline chapter", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { serverBaseUrl: "http://127.0.0.1:4567", mockMode: true, connectionStatus: "connected", autoDeleteReadChapters: false, autoDownloadCount: 0 } })));
  let broken = true, corruptResponses = 0;
  await page.route("**/demo/paper-garden-page.webp", (route) => { if (broken) corruptResponses++; return route.fulfill(broken
    ? { status: 200, contentType: "image/webp", body: "<html>Temporary source error</html>" }
    : { contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="320" height="480" fill="#31574e"/></svg>' }); });
  await page.goto("/manga/10001");
  await page.getByRole("button", { name: "Save Chapter 1: The Journey Begins for offline reading", exact: true }).click();
  await expect(page.getByRole("button", { name: "Retry download of Chapter 1: The Journey Begins", exact: true })).toBeVisible();
  const stored = () => page.evaluate(async () => {
    const open = indexedDB.open("yomikura-offline", 4);
    const db = await new Promise<IDBDatabase>((resolve, reject) => { open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error); });
    try { return await new Promise<number>((resolve, reject) => { const request = db.transaction("chapters").objectStore("chapters").count(); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); }
    finally { db.close(); }
  });
  expect(await stored()).toBe(0);
  expect(corruptResponses).toBeGreaterThan(0);
  broken = false; await page.getByRole("button", { name: "Retry download of Chapter 1: The Journey Begins", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove offline download of Chapter 1: The Journey Begins", exact: true })).toBeVisible();
  expect(await stored()).toBe(1);
});

for (const paused of [false,true]) test(paused ? "device pause survives restart until Resume and reuses the verified page" : "relaunching the browser resumes an interrupted device chapter past the verified page", async ({ baseURL }, testInfo) => {
  test.setTimeout(60_000);
  const profileRoot = join(process.cwd(), ".cache");
  await mkdir(profileRoot, { recursive: true });
  const profile = await mkdtemp(join(profileRoot, "pw-dl-"));
  const options = { ...testInfo.project.use.launchOptions, baseURL, headless: true, serviceWorkers: "block" as const };
  const chapter = "Chapter 1: The Journey Begins";
  const unfinished = "**/demo/paper-garden-page.webp";
  let context = await chromium.launchPersistentContext(profile, options);
  let release!: () => void;
  const heldRequest = new Promise<void>((resolve) => { release = resolve; });
  try {
    await context.addInitScript(() => localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { serverBaseUrl: "http://127.0.0.1:4567", mockMode: true, connectionStatus: "connected", autoDeleteReadChapters: false, autoDownloadCount: 0 } })));
    await context.route(unfinished, async (route) => {
      if (route.request().resourceType() !== "fetch") return route.continue();
      await heldRequest;
      await route.abort().catch(() => undefined);
    });
    const page = context.pages()[0];
    await page.goto("/manga/10001");
    const secondPage = page.waitForRequest((request) => request.resourceType() === "fetch" && request.url().endsWith("/demo/paper-garden-page.webp"));
    await page.getByRole("button", { name: `Save ${chapter} for offline reading`, exact: true }).click();
    await secondPage;
    const verified = await page.evaluate(async () => {
      const request = indexedDB.open("yomikura-offline", 4);
      const db = await new Promise<IDBDatabase>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      try {
        const read = db.transaction("download-jobs").objectStore("download-jobs").getAll();
        const jobs = await new Promise<typeof read.result>((resolve, reject) => { read.onsuccess = () => resolve(read.result); read.onerror = () => reject(read.error); });
        const job = jobs.find((row) => row.chapterId === 20001);
        return { status: job?.status, url: job?.checkpoint?.pages[0]?.url as string | undefined };
      } finally { db.close(); }
    });
    expect(verified.status).toBe("downloading");
    expect(verified.url).toBeTruthy();
    if(paused){
      await page.goto("/downloads");
      await page.getByRole("button",{name:/^Pause save/}).click();
      await expect(page.getByRole("button",{name:/^Resume save/})).toBeVisible();
    }
    await context.close();
    release();

    context = await chromium.launchPersistentContext(profile, options);
    const requests: string[] = [];
    await context.route(/\/demo\/paper-garden(?:-page)?\.webp$/, (route) => {
      if (route.request().resourceType() === "fetch") requests.push(new URL(route.request().url()).pathname);
      return route.continue();
    });
    const restarted = context.pages()[0];
    if(paused){
      await restarted.goto("/downloads");
      const resume=restarted.getByRole("button",{name:/^Resume save/});
      await expect(resume).toBeVisible();
      expect(requests).toEqual([]);
      await resume.click();
      await expect(restarted.getByRole("button",{name:/^Keep offline/})).toBeVisible();
    }
    await restarted.goto("/manga/10001");
    await expect(restarted.getByRole("button", { name: `Remove offline download of ${chapter}`, exact: true })).toBeVisible();
    expect(requests).toEqual(["/demo/paper-garden-page.webp"]);
    expect(await restarted.evaluate(async (url) => !!await (await caches.open("yomikura-page-cache")).match(url), verified.url!)).toBe(true);
  } finally {
    release();
    await context.close();
  }
});

test("cleanup protection choices persist without inventing unavailable storage capacity", async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { serverBaseUrl: "http://127.0.0.1:4567", mockMode: true, connectionStatus: "connected" } }));
    Object.defineProperty(navigator.storage, "estimate", { value: async () => ({ usage: 1024 }) });
  });
  await page.goto("/settings/offline");
  await page.getByRole("checkbox", { name: "Remove finished downloads automatically", exact: true }).check();
  await page.getByRole("combobox",{name:"Remove finished copies from"}).click();
  await page.getByRole("option",{name:"This device only"}).click();
  await expect(page.getByRole("checkbox", { name: "Keep bookmarked chapters", exact: true })).toBeChecked();
  await page.getByRole("combobox", { name: "Keep recent completed chapters", exact: true }).click(); await page.getByRole("option", { name: "Keep 3", exact: true }).click();
  await page.getByRole("combobox", { name: "Wait before removing files", exact: true }).click(); await page.getByRole("option", { name: "24 hours", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("combobox",{name:"Remove finished copies from"})).toContainText("This device only");
  await expect(page.getByRole("combobox", { name: "Keep recent completed chapters", exact: true })).toContainText("Keep 3");
  await expect(page.getByRole("combobox", { name: "Wait before removing files", exact: true })).toContainText("24 hours");
  await expect(page.getByText("1 KB · Capacity unavailable", { exact: true })).toBeVisible();
  await expect(page.getByRole("meter", { name: "Estimated site storage used", exact: true })).toHaveCount(0);
});

for(const desktop of [false,true])for(const boundary of ["page","chapter"] as const){
  test("storage pressure at "+boundary+" keeps verified work and unrelated books · Desktop "+desktop,async({page})=>{
    if(desktop)await desktopPreview(page,1024,768,"dark");
    await page.addInitScript(boundary=>{
      localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
        serverBaseUrl:"http://127.0.0.1:4567",mockMode:true,connectionStatus:"connected",
        autoDeleteReadChapters:false,autoDownloadCount:0,
      }}));
      const deny=()=>{
        sessionStorage.setItem("blocked",boundary);
        throw new DOMException("Test quota","QuotaExceededError");
      };
      const writePage=Cache.prototype.put;
      Cache.prototype.put=function(request,response){
        if(boundary==="page" && !sessionStorage.getItem("space") && String(request).includes("paper-garden-page.webp"))deny();
        return writePage.call(this,request,response);
      };
      const publish=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(value,key){
        if(boundary==="chapter" && !sessionStorage.getItem("space") && this.name==="chapters" && value.id===20001)deny();
        return publish.call(this,value,key);
      };
    },boundary);
    const reads:string[]=[];
    await page.route("**/demo/paper-garden*.webp",route=>{
      if(route.request().resourceType()==="fetch")reads.push(new URL(route.request().url()).pathname);
      return route.continue();
    });
    const inspect=()=>page.evaluate(async()=>{
      const open=indexedDB.open("yomikura-offline");
      const db=await new Promise<IDBDatabase>((ok,no)=>{open.onsuccess=()=>ok(open.result);open.onerror=()=>no(open.error)});
      try{
        const all=async(name:string)=>new Promise<any[]>((ok,no)=>{
          const r=db.transaction(name).objectStore(name).getAll();
          r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
        });
        const chapters=await all("chapters");
        const job=(await all("download-jobs")).find(row=>row.chapterId===20001);
        const existing=chapters.find(row=>row.id===20002);
        const cache=await caches.open("yomikura-page-cache");
        const proof=await Promise.all(existing.cachedUrls.map(async(url:string)=>{
          const data=await (await cache.match(url))!.arrayBuffer();
          return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)));
        }));
        return {existing,proof,saved:chapters.some(row=>row.id===20001),status:job?.status,
          pages:Object.keys(job?.checkpoint?.pages??{}).length};
      }finally{db.close()}
    });
    await page.goto("/manga/10002");
    const save=page.getByRole("button",{name:/^Save Chapter .* for offline reading$/});
    const done=page.getByRole("button",{name:/^Remove offline download of Chapter /});
    await save.click();
    await expect(done).toBeVisible();
    const {existing,proof}=await inspect();
    await page.goto("/manga/10001");
    await save.click();
    const retry=page.getByRole("button",{name:/^Retry download of Chapter /});
    await expect(retry).toBeVisible();
    expect(await page.evaluate(()=>sessionStorage.getItem("blocked"))).toBe(boundary);
    await expect.poll(inspect).toMatchObject({existing,proof,saved:false,status:"failed",pages:boundary==="page"?1:2});
    await page.reload();
    await expect(retry).toBeVisible();
    reads.length=0;
    await page.evaluate(()=>sessionStorage.setItem("space","available"));
    await retry.click();
    await expect(done).toBeVisible();
    expect(await inspect()).toMatchObject({existing,proof,saved:true,pages:0});
    expect(reads).toEqual(boundary==="page"?["/demo/paper-garden-page.webp"]:[]);
  });
}

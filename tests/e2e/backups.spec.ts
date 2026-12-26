import { translations } from "../../src/locales/translations";
import type englishBackup from "../../src/locales/backup/backup-en";
import type englishPrefs from "../../src/locales/preferences/preferences-en";
import { chooseOption } from "./fixtures/themedSelect";
import { chromium, expect, test, type BrowserContext } from "@playwright/test";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { mockSdk } from "../../src/api/graphql/mockSdk";

const backend = "http://127.0.0.1:45679";
const archive = gzipSync("Synthetic library backup fixture");
const reviewRestore = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: "Choose what to restore" }).getByRole("button", { name: "Review restore" }).click();

async function connectFixture(context: BrowserContext, options: { language?: string; offline?: boolean; failStorage?: boolean; restoreFails?: boolean; expiredStatus?: boolean; missingSource?: string; invalidBackup?: boolean } = {}) {
  const state = { flags:undefined as Record<string,boolean>|undefined, validations: 0, restores: 0, safetyVerifiedBeforeRestore: false, exports: 0, marker: "11111111-1111-4111-8111-111111111111",
    restoreState: options.expiredStatus ? null : options.restoreFails ? "FAILURE" : "SUCCESS" };
  await context.addInitScript(({ backend, failStorage, language }) => {
    if (!localStorage.getItem("yomikura-library-sessions-v1")) localStorage.setItem("yomikura-library-sessions-v1", JSON.stringify({ [backend]: { marker: "11111111-1111-4111-8111-111111111111" } }));
    if (!localStorage.getItem("yomikura-settings")) {
      localStorage.setItem("yomikura-settings", JSON.stringify({ state: { language, serverBaseUrl: backend, mockMode: false, connectionStatus: "connected", backupIntervalHours: 0 }, version: 0 }));
    }
    if (failStorage) {
      const original = indexedDB.open.bind(indexedDB);
      indexedDB.open = (name, version) => {
        if (name === "yomikura-library-backups") throw new DOMException("Fixture device storage is full", "QuotaExceededError");
        return original(name, version);
      };
    }
  }, { backend, failStorage: !!options.failStorage, language: options.language ?? "en" });
  await context.route(`${backend}/**`, async (route) => {
    if (options.offline) return route.abort("connectionrefused");
    if (route.request().url().includes("/export/")) return route.fulfill({ contentType: "application/gzip", body: archive });
    if (new URL(route.request().url()).pathname !== "/api/graphql") return route.fulfill({ status: 404, body: "No fixture resource" });
    if (route.request().headers()["content-type"]?.startsWith("multipart/form-data")) {
      if (route.request().postData()?.includes("query ValidateBackup")) {
        state.validations++;
        if (options.invalidBackup) return route.fulfill({ json: { errors: [{ message: "Invalid backup content" }] } });
        return route.fulfill({ json: { data: { validateBackup: { missingSources: options.missingSource ? [{ name: options.missingSource }] : [], missingTrackers: [] } } } });
      }
      state.restores += 1;
      state.safetyVerifiedBeforeRestore = await route.request().frame().evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open("yomikura-library-backups", 1);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          return await new Promise<boolean>((resolve, reject) => {
            const transaction = db.transaction("backups", "readonly");
            const request = transaction.objectStore("backups").getAll();
            request.onsuccess = () => resolve(request.result.some((item) => item.purpose === "safety" && item.verified && item.blob.size > 0));
            request.onerror = () => reject(request.error);
          });
        } finally { db.close(); }
      });
      return route.fulfill({ json: { data: { restoreBackup: { id: "restore-fixture", status: { state: "RESTORING_MANGA", mangaProgress: 0, totalManga: 1 } } } } });
    }
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    let data: unknown;
    if (name === "YomikuraLibraryIdentity") {
      data = { metas: { nodes: [{ key: "yomikura.library.identity.v1", value: state.marker }] } };
    } else if (name === "YomikuraCreateLibraryIdentity") {
      state.marker = variables.value;
      data = { setGlobalMeta: { meta: { key: "yomikura.library.identity.v1", value: state.marker } } };
    } else if (name === "CreateBackup") {
      state.flags=variables.input.flags;
      state.exports += 1;
      data = { createBackup: { url: `/export/temporary-${state.exports}.tachibk` } };
    } else if (name === "GetRestoreStatus") {
      data = { restoreStatus: state.restoreState === null ? null : { state: state.restoreState, mangaProgress: 1, totalManga: 1 } };
    } else {
      const method = (mockSdk as unknown as Record<string, (variables: unknown) => Promise<unknown>>)[name];
      if (!method) throw new Error(`Unhandled backup fixture operation: ${name}`);
      data = await method(variables);
    }
    await route.fulfill({ json: { data } });
  });
  return state;
}

test("backups from two libraries at the same address retain distinct origins", async ({ context, page }) => {
  const state = await connectFixture(context);
  await page.goto("/settings/backup");
  await page.getByRole("button", { name: "Create & Download Backup", exact: true }).click();
  const saved = page.getByRole("region", { name: "Saved backups" });
  await expect(saved.getByRole("listitem")).toHaveCount(1);
  await expect(saved.getByText("Matches connected library", { exact: true })).toHaveCount(1);
  state.marker = "22222222-2222-4222-8222-222222222222";
  await page.reload();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("yomikura-library-sessions-v1")!)["http://127.0.0.1:45679"].marker)).toBe(state.marker);
  await page.getByRole("button", { name: "Create & Download Backup", exact: true }).click();
  await expect(saved.getByRole("listitem")).toHaveCount(2);
  await expect(saved.getByText("From another library · kept for recovery", { exact: true })).toHaveCount(1);
  await expect(saved.getByText("Matches connected library", { exact: true })).toHaveCount(1);
  expect(state.exports).toBe(2);
});

test("a retained backup survives Chrome restart and exports with the server unavailable", async ({ baseURL }, info) => {
  test.setTimeout(60_000);
  await mkdir(join(process.cwd(), ".cache"), { recursive: true });
  const profile = await mkdtemp(join(process.cwd(), ".cache", "bk-"));
  const options = { ...info.project.use.launchOptions, headless: true, baseURL, serviceWorkers: "block" as const };
  let context = await chromium.launchPersistentContext(profile, options);
  try {
    await connectFixture(context);
    let page = await context.newPage();
    await page.goto("/settings/backup");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Create & Download Backup", exact: true }).click();
    await (await download).saveAs(info.outputPath("initial-export.tachibk"));
    await expect(page.getByText("Backup saved and verified on this device.", { exact: false })).toBeVisible();
    await expect(page.getByRole("region", { name: "Saved backups" }).getByRole("listitem")).toHaveCount(1);
    await context.close();

    context = await chromium.launchPersistentContext(profile, options);
    await connectFixture(context, { offline: true });
    page = await context.newPage();
    await page.goto("/settings/backup");
    const saved = page.getByRole("region", { name: "Saved backups" });
    await expect(saved.getByRole("listitem")).toHaveCount(1);
    const retainedExport = page.waitForEvent("download");
    await saved.getByRole("button", { name: "Export", exact: true }).click();
    const path = info.outputPath("export-after-restart.tachibk");
    await (await retainedExport).saveAs(path);
    expect(await readFile(path)).toEqual(archive);
    await page.screenshot({ path: info.outputPath("saved-backup-after-restart.png") });

    await page.evaluate(() => {
      const settings = JSON.parse(localStorage.getItem("yomikura-settings")!);
      settings.state.serverBaseUrl = "http://127.0.0.1:45678";
      settings.state.profiles = [{ id: "other", name: "Other server", url: settings.state.serverBaseUrl }];
      settings.state.activeProfileId = "other";
      localStorage.setItem("yomikura-settings", JSON.stringify(settings));
    });
    await context.route("http://127.0.0.1:45678/**", (route) => route.abort());
    await page.reload();
    await expect(saved.getByText("No saved backups for this server.")).toBeVisible();
  } finally { await context.close(); }
});

test("a failed safety-copy write blocks restore and cannot report automatic backup success", async ({ context, page }) => {
  const state = await connectFixture(context, { failStorage: true });
  await page.goto("/settings/backup");
  await page.locator('input[type="file"][accept=".tachibk"]').setInputFiles({ name: "fixture.tachibk", mimeType: "application/gzip", buffer: archive });
  await reviewRestore(page);
  await page.getByRole("button", { name: "Back up and restore", exact: true }).click();
  await expect(page.getByText(/Restore stopped because its safety backup could not be saved and verified/)).toBeVisible();
  expect(state.restores).toBe(0);
  await chooseOption(page.getByLabel("Device backup schedule"), "12");
  await expect(page.getByText(/Device backup failed\./)).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("yomikura-settings")!).state.lastScheduledBackupAt)).toBe(0);
});

test("automatic backup uses a retained artifact and does not repeat after reload", async ({ context, page }) => {
  const state = await connectFixture(context);
  await page.goto("/settings/backup");
  await page.evaluate(() => {
    const settings = JSON.parse(localStorage.getItem("yomikura-settings")!);
    // A legacy success timestamp without a retained file must not postpone a real backup.
    settings.state = { ...settings.state, lastScheduledBackupAt: Date.now(), scheduledBackupStatus: "success", backupIntervalHours: 12 };
    localStorage.setItem("yomikura-settings", JSON.stringify(settings));
  });
  await page.reload();
  await expect(page.getByText(/Last device backup:/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Saved backups" }).getByText(/Automatic ·/)).toBeVisible();
  expect(state.exports).toBe(1);
  await page.reload();
  await expect(page.getByText(/Last device backup:/)).toBeVisible();
  expect(state.exports).toBe(1);
});

for (const restoreFails of [false, true]) {
  test(`restore ${restoreFails ? "failure" : "success"} retains a verified safety copy before upload`, async ({ context, page }) => {
    const state = await connectFixture(context, { restoreFails });
    await page.goto("/settings/backup");
    await page.locator('input[type="file"][accept=".tachibk"]').setInputFiles({ name: "fixture.tachibk", mimeType: "application/gzip", buffer: archive });
    await reviewRestore(page);
    await page.getByRole("button", { name: "Back up and restore", exact: true }).click();
    await expect(page.getByText(restoreFails ? /Restore could not be confirmed\. The safety backup/ : /^Backup restored[ .]/).first()).toBeVisible();
    expect(state.restores).toBe(1);
    if (!restoreFails) await expect(page.getByText(/^Backup restored[ .]/)).toHaveCount(1);
    expect(state.safetyVerifiedBeforeRestore).toBe(true);
    await expect(page.getByRole("region", { name: "Saved backups" }).getByText(/Safety copy/)).toBeVisible();
  });
}

test("rejects a server-invalid backup before making a safety copy or uploading a restore", async ({ context, page }) => {
  const state = await connectFixture(context, { invalidBackup: true });
  await page.goto("/settings/backup");
  await page.locator('input[type="file"][accept=".tachibk"]').setInputFiles({ name: "fixture.tachibk", mimeType: "application/gzip", buffer: archive });
  await reviewRestore(page);
  await expect(page.getByRole("alert").filter({ hasText: "Suwayomi could not validate this backup" })).toBeVisible();
  expect(state.validations).toBe(1);
  expect(state.exports).toBe(0);
  expect(state.restores).toBe(0);
});

test("makes missing sources visible before restoring", async ({ context, page }) => {
  const state = await connectFixture(context, { missingSource: "Fixture source" });
  await page.goto("/settings/backup");
  await page.locator('input[type="file"][accept=".tachibk"]').setInputFiles({ name: "fixture.tachibk", mimeType: "application/gzip", buffer: archive });
  await reviewRestore(page);
  const review = page.getByRole("alertdialog", { name: "Restore with missing sources or trackers?" });
  await expect(review.getByText(/Fixture source/)).toBeVisible();
  expect(state.exports).toBe(0);
  expect(state.restores).toBe(0);
  await review.getByRole("button", { name: "Back up and restore anyway", exact: true }).click();
  await expect(page.getByRole("region", { name: "Saved backups" }).getByText(/Safety copy/)).toBeVisible();
  await expect.poll(() => state.restores).toBe(1);
});

test("keeps writes paused after restore status expires and rechecks before explicit recovery", async ({ context, page }) => {
  const state = await connectFixture(context, { expiredStatus: true });
  const oldMarker = state.marker;
  await page.goto("/settings/backup");
  await page.locator('input[type="file"][accept=".tachibk"]').setInputFiles({ name: "fixture.tachibk", mimeType: "application/gzip", buffer: archive });
  await reviewRestore(page);
  await page.getByRole("button", { name: "Back up and restore", exact: true }).click();
  const recovery = page.getByRole("region", { name: "Restore recovery" });
  await expect(recovery.getByText(/Suwayomi no longer has a result/)).toBeVisible();
  await page.reload();
  await expect(recovery.getByText(/Device updates remain paused/)).toBeVisible();
  expect(state.marker).toBe(oldMarker);

  await recovery.getByRole("button", { name: "Keep current library and resume" }).click();
  state.restoreState = "RESTORING_MANGA";
  await page.getByRole("button", { name: "Keep current library", exact: true }).click();
  await expect(recovery.getByText(/Suwayomi is restoring your library/)).toBeVisible();
  expect(state.marker).toBe(oldMarker);

  state.restoreState = null;
  await recovery.getByRole("button", { name: "Check restore status" }).click();
  await recovery.getByRole("button", { name: "Keep current library and resume" }).click();
  await page.getByRole("button", { name: "Keep current library", exact: true }).click();
  await expect(recovery).toHaveCount(0);
  expect(state.marker).not.toBe(oldMarker);
  await expect(page.getByRole("region", { name: "Saved backups" }).getByText(/Safety copy/)).toBeVisible();
});

test("custom export sends all seven choices and keeps its description after reload",async({context,page})=>{
  const state=await connectFixture(context);
  await page.goto("/settings/backup");
  await page.getByLabel("Choose backup sections").check();
  await page.getByRole("checkbox",{name:"Books",exact:true}).uncheck();
  await expect(page.getByRole("checkbox",{name:"Tracker links",exact:true})).toBeDisabled();
  await page.getByRole("button",{name:"Create & Download Backup"}).click();
  await expect(page.getByText("Requested sections · Collections")).toBeVisible();
  expect(state.flags).toEqual({includeManga:false,includeCategories:true,includeChapters:false,
    includeHistory:false,includeTracking:false,includeClientData:false,includeServerSettings:false});
  await page.reload();
  await expect(page.getByText("Requested sections · Collections")).toBeVisible();
  expect(state.exports).toBe(1);
});

for (const mode of ["success","ignored","changed","cancel","older"] as const) {
  test("server schedule review and readback · "+mode,async({context,page})=>{
    await connectFixture(context);
    const settings={backupInterval:0,backupTime:"00:00",backupTTL:14,autoBackupIncludeManga:true,
      autoBackupIncludeCategories:true,autoBackupIncludeChapters:true,autoBackupIncludeHistory:true,
      autoBackupIncludeTracking:true,autoBackupIncludeClientData:false,autoBackupIncludeServerSettings:false};
    const writes:object[]=[];
    await page.route(backend+"/api/graphql",async route=>{
      const {operationName,variables}=route.request().postDataJSON();
      if(operationName==="BackupSchedule")return route.fulfill({json:{data:{aboutServer:{name:"Suwayomi-Server",
        version:mode==="older"?"v2.2.0":"v2.4.2373"},settings}}});
      if(operationName!=="SaveBackupSchedule")return route.fallback();
      writes.push(variables.input.settings);
      if(mode!=="ignored")Object.assign(settings,variables.input.settings);
      await route.fulfill({json:{data:{setSettings:{settings}}}});
    });
    await page.goto("/settings/backup");
    await page.locator("#server-backup-schedule").click();
    if(mode==="older"){
      await expect(page.getByText(/Schedule unavailable/)).toBeVisible();
      expect(writes).toHaveLength(0);return;
    }
    await chooseOption(page.getByRole("combobox",{name:"Server backup schedule"}),"1");
    await page.getByLabel("Server time").fill("06:45");
    await page.getByLabel("Keep for days").fill("0");
    await page.getByRole("button",{name:"Review server schedule"}).click();
    const review=page.getByRole("alertdialog");
    await expect(review).toContainText("06:45");
    expect(writes).toHaveLength(0);
    if(mode==="changed")settings.backupTTL=72;
    await review.getByRole("button",{name:mode==="cancel"?"Cancel":"Save server schedule",exact:true}).click();
    if(mode==="cancel" || mode==="changed"){
      if(mode==="changed")await expect(page.getByText(/Server schedule changed/)).toBeVisible();
      expect(writes).toHaveLength(0);return;
    }
    await expect(page.getByText(mode==="ignored"?/Schedule change unconfirmed/:/Server settings verified/)).toBeVisible();
    expect(writes).toEqual([{backupInterval:1,backupTime:"06:45",backupTTL:0}]);
    await expect(page.locator("#backup-schedule")).toHaveAttribute("data-value","0");
  });
}

test("a lost restore reply keeps a durable pause across reload and never repeats the upload",async({context,page})=>{
  const state=await connectFixture(context);
  let attempted=0;
  await page.route(backend+"/api/graphql",async route=>{
    const req=route.request();
    if(!req.headers()["content-type"]?.includes("multipart") || !req.postData()?.includes("mutation RestoreBackup"))return route.fallback();
    attempted++;
    await route.abort("failed");
  });
  await page.goto("/settings/backup");
  await page.locator('input[accept=".tachibk"]').setInputFiles({name:"fixture.tachibk",mimeType:"application/gzip",buffer:archive});
  await reviewRestore(page);
  await page.getByRole("button",{name:"Back up and restore",exact:true}).click();
  const panel=page.getByRole("region",{name:"Restore recovery"});
  await expect(panel).toContainText("upload was not confirmed");
  await page.reload();
  await expect(panel).toContainText("upload was not confirmed");
  await expect(page.getByText(/Safety copy ·/)).toBeVisible();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("button", { name: "Check restore status" }).press("Escape");
  await expect(settings).toHaveCount(0);
  await expect(panel).toHaveCount(1);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(settings.getByRole("region", {name:"Restore recovery"})).toContainText("upload was not confirmed");
  await expect(page.locator('[aria-label="Restore recovery"]')).toHaveCount(1);
  expect(attempted).toBe(1);
  expect(state.exports).toBe(1);
});

test("a different marker after a reported success requires an explicit review",async({context,page})=>{
  const state=await connectFixture(context);
  const changed="33333333-3333-4333-8333-333333333333";
  await page.route(backend+"/api/graphql",async route=>{
    const req=route.request();
    if(req.headers()["content-type"]?.includes("json") && req.postDataJSON().operationName==="GetRestoreStatus")state.marker=changed;
    await route.fallback();
  });
  await page.goto("/settings/backup");
  await page.locator('input[accept=".tachibk"]').setInputFiles({name:"review.tachibk",mimeType:"application/gzip",buffer:archive});
  await reviewRestore(page);
  await page.getByRole("button",{name:"Back up and restore",exact:true}).click();
  const panel=page.getByRole("region",{name:"Restore recovery"});
  await expect(panel).toContainText("identity changed");
  expect(state.marker).toBe(changed);
  await panel.getByRole("button",{name:"Keep current library and resume"}).click();
  await page.getByRole("alertdialog").getByRole("button",{name:"Cancel",exact:true}).click();
  expect(state.marker).toBe(changed);
  expect(state.restores).toBe(1);
});

test("one active restore in another tab prevents a second upload",async({context,page})=>{
  const state=await connectFixture(context);
  await page.goto("/settings/backup");
  const other=await context.newPage();
  await other.goto("/settings/backup");
  await other.evaluate(async ()=>{
    await new Promise<void>(resolve=>{
      void navigator.locks.request("yomikura-library-restores-v1",async()=>{
        resolve();
        await new Promise(()=>{});
      });
    });
  });
  await page.locator('input[accept=".tachibk"]').setInputFiles({name:"fixture.tachibk",mimeType:"application/gzip",buffer:archive});
  await reviewRestore(page);
  await page.getByRole("button",{name:"Back up and restore",exact:true}).click();
  await expect(page.getByText(/Restore could not be confirmed/)).toBeVisible();
  expect(state.restores).toBe(0);
  expect(state.exports).toBe(1);
  await other.close();
});

test("a truncated gzip backup never reaches server validation",async({context,page})=>{
  const state=await connectFixture(context);
  await page.goto("/settings/backup");
  await page.locator('input[accept=".tachibk"]').setInputFiles({name:"broken.tachibk",mimeType:"application/gzip",buffer:archive.subarray(0,-5)});
  await expect(page.getByRole("alert").filter({hasText:"damaged"})).toBeVisible();
  expect(state.validations).toBe(0);
  expect(state.restores).toBe(0);
  expect(state.exports).toBe(0);
});

test("a review opened by a deleted profile can recover explicitly without replay",async({context,page})=>{
  const state=await connectFixture(context);
  await page.addInitScript(({backend,marker})=>{
    localStorage.setItem("yomikura-library-restores-v1",JSON.stringify({[backend]:{
      profile:"removed",token:"44444444-4444-4444-8444-444444444444",originalMarker:marker,
    }}));
  },{backend,marker:state.marker});
  await page.goto("/settings/backup");
  const recovery=page.getByRole("region",{name:"Restore recovery"});
  const keep=recovery.getByRole("button",{name:"Keep current library and resume"});
  await keep.click();
  await expect(page.getByRole("alertdialog")).toContainText("original profile is no longer available");
  await page.getByRole("alertdialog").getByRole("button",{name:"Keep current library",exact:true}).click();
  await expect(recovery).toHaveCount(0);
  expect(state.restores).toBe(0);
  expect(state.exports).toBe(0);
});

test("a new marker during a markerless review stays untouched and keeps the pause",async({context,page})=>{
  const state=await connectFixture(context);
  const replacement="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  await page.addInitScript(backend=>{
    localStorage.setItem("yomikura-library-restores-v1",JSON.stringify({[backend]:{
      token:"44444444-4444-4444-8444-444444444444",
    }}));
  },backend);
  let reads=0, writes=0;
  await page.route(backend+"/api/graphql",async route=>{
    const op=route.request().postDataJSON().operationName;
    if(op==="YomikuraCreateLibraryIdentity")writes++;
    if(op!=="YomikuraLibraryIdentity")return route.fallback();
    reads++;
    const nodes=reads<3 ? [] : [{key:"yomikura.library.identity.v1",value:replacement}];
    await route.fulfill({json:{data:{metas:{nodes}}}});
  });
  await page.goto("/settings/backup");
  const panel=page.getByRole("region",{name:"Restore recovery"});
  await panel.getByRole("button",{name:"Keep current library and resume"}).click();
  await expect(page.getByRole("alertdialog")).toContainText("no marker");
  await page.getByRole("alertdialog").getByRole("button",{name:"Keep current library",exact:true}).click();
  await expect.poll(()=>reads).toBeGreaterThanOrEqual(3);
  await expect(panel).toContainText("identity changed");
  expect(writes).toBe(0);
  expect(state.restores).toBe(0);
  expect(await page.evaluate(backend=>JSON.parse(localStorage.getItem("yomikura-library-restores-v1")!)[backend].completedMarker,backend)).toBeUndefined();
});

test("changing profiles during server validation invalidates the review even at the same address",async({context,page})=>{
  const state=await connectFixture(context);
  await page.addInitScript(backend=>{
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{serverBaseUrl:backend,
      activeProfileId:"one",profiles:[{id:"one",name:"First",url:backend},{id:"two",name:"Second",url:backend}],
      mockMode:false,connectionStatus:"connected"}}));
  },backend);
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  let pending=false;
  await page.route(backend+"/api/graphql",async route=>{
    const req=route.request();
    if(req.headers()["content-type"]?.includes("multipart") && req.postData()?.includes("query ValidateBackup")){
      pending=true;
      await hold;
    }
    await route.fallback();
  });
  await page.goto("/settings/backup");
  await page.locator('input[accept=".tachibk"]').setInputFiles({name:"fixture.tachibk",mimeType:"application/gzip",buffer:archive});
  await reviewRestore(page);
  await expect.poll(()=>pending).toBe(true);
  await chooseOption(page.getByRole("combobox",{name:"Server profile"}),"two");
  release();
  await expect.poll(()=>state.validations).toBe(1);
  await expect(page.getByRole("button",{name:"Create & Download Backup"})).toBeEnabled();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  expect(state.restores).toBe(0);
  expect(state.exports).toBe(0);
});

test("a failed device backup raises one discreet notification without exposing the error",async({context,page,baseURL})=>{
  await context.grantPermissions(["notifications"],{origin:baseURL});
  await connectFixture(context,{failStorage:true});
  await page.addInitScript(()=>localStorage.setItem("yomikura-system-notifications-v1",JSON.stringify({enabled:true,background:false})));
  await page.goto("/settings/backup");
  await page.evaluate(async()=>{await navigator.serviceWorker.ready});
  await chooseOption(page.getByLabel("Device backup schedule"),"12");
  await expect(page.getByText(/Device backup failed\./)).toBeVisible();
  await expect.poll(()=>page.evaluate(async()=>(await (await navigator.serviceWorker.ready).getNotifications())
    .map(n=>[n.tag,n.body]))).toEqual([["yomikura.backup","Open Yomikura to review activity."]]);
});

test("Escape dismisses only the restore choices and returns to the file control without uploading",async({context,page})=>{
  const state=await connectFixture(context);
  await page.goto("/settings/backup");
  const settings=page.getByRole("dialog",{name:"Settings",exact:true});
  const file=settings.locator('input[accept=".tachibk"]');
  await expect(file).toBeEnabled();
  await file.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(file).toBeFocused();
  await expect(file.locator("..")).toHaveCSS("outline-style","solid");
  await file.setInputFiles({name:"cancel.tachibk",mimeType:"application/gzip",buffer:archive});
  const picker=page.getByRole("dialog",{name:"Choose what to restore"});
  const books=picker.getByRole("checkbox").first();
  await books.press("Space");
  await expect(books).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(settings).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/backup$/);
  await expect(file).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
  expect(state.restores).toBe(0);
  expect(state.exports).toBe(0);
  expect(state.validations).toBe(0);
});

test("phone backup guidance explains the destination before any validation upload",async({context,page},info)=>{
  const state=await connectFixture(context);
  await page.setViewportSize({width:1024,height:768});
  await page.goto("/settings/backup");
  await expect(page.getByText(/tachibk file from Mihon/)).toBeVisible();
  const file=page.locator('input[accept=".tachibk"]');
  await file.setInputFiles({name:"phone-example.tachibk",mimeType:"application/gzip",buffer:archive});
  const picker=page.getByRole("dialog",{name:"Choose what to restore"});
  const review=picker.getByRole("button",{name:"Review restore"});
  await expect(review).toHaveAccessibleDescription(new RegExp("entire file to "+backend));
  await expect(picker.getByText(/entire file to/)).toBeInViewport();
  await expect(picker.getByRole("heading")).toBeInViewport({ratio:1});
  await expect(picker.getByText(/phone-example/)).toBeInViewport({ratio:1});
  await expect(review).toBeInViewport({ratio:1});
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.screenshot({path:info.outputPath("review.png")});
  await expect(picker.locator("summary")).toHaveText("Mihon and Tachiyomi backups");
  await picker.locator("summary").press("Enter");
  await expect(picker.getByText(/won’t apply phone settings or transfer downloaded pages/)).toBeVisible();
  await expect(picker.getByText(/Some sources may need an extension/)).toBeVisible();
  await expect(picker.locator("details")).not.toContainText(/filter/i);
  await page.screenshot({path:info.outputPath("phone.png")});
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  expect([state.validations,state.restores,state.exports]).toEqual([0,0,0]);
});

test("phone review sends one validation and final Cancel never starts a restore", async({context,page})=>{
  const state=await connectFixture(context);
  await page.goto("/settings/backup");
  await page.locator('input[accept=".tachibk"]').setInputFiles({name:"example.tachibk",mimeType:"application/gzip",buffer:archive});
  const picker=page.getByRole("dialog",{name:"Choose what to restore"});
  await expect(picker).toBeVisible();
  expect(state.validations).toBe(0);
  await reviewRestore(page);
  const confirmation=page.getByRole("alertdialog");
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole("button",{name:"Cancel",exact:true}).click();
  await expect(confirmation).toHaveCount(0);
  expect([state.validations,state.restores,state.exports]).toEqual([1,0,0]);
});

for (const language of Object.keys(translations)) {
  test("translated backup choices and cancelling a server-wide schedule · "+language, async ({context, page}, info) => {
    const labels: typeof englishPrefs = (await import("../../src/locales/preferences/preferences-" + language)).default;
    const copy: typeof englishBackup = (await import("../../src/locales/backup/backup-" + language)).default;
    const state = await connectFixture(context, {language});
    const settings = { backupInterval:0, backupTime:"01:15", backupTTL:14, autoBackupIncludeManga:true,
      autoBackupIncludeCategories:true, autoBackupIncludeChapters:true, autoBackupIncludeHistory:true,
      autoBackupIncludeTracking:true, autoBackupIncludeClientData:false, autoBackupIncludeServerSettings:false };
    const writes: unknown[] = [];
    await page.route(backend + "/api/graphql", async route => {
      const {operationName,variables} = route.request().postDataJSON();
      if (operationName === "BackupSchedule") return route.fulfill({json:{data:{aboutServer:{
        name:"Suwayomi-Server",version:"v2.4.2373"},settings}}});
      if (operationName === "SaveBackupSchedule") {
        writes.push(variables.input);
        return route.abort();
      }
      return route.fallback();
    });
    await page.setViewportSize({width:1024,height:768});
    await page.goto("/settings/backup");
    await expect(page.locator("#backup-schedule")).toHaveAccessibleName(labels.backupSchedule);
    const custom = page.getByRole("checkbox",{name:labels.backupSections,exact:true});
    await custom.check();
    const chapters = page.getByRole("checkbox",{name:copy.chapterProgress,exact:true});
    await expect(chapters).toBeChecked();
    const fields = page.locator("fieldset").filter({has:chapters}).last();
    await fields.getByRole("checkbox").first().uncheck();
    await expect(chapters).toBeDisabled();
    await expect(page.getByRole("checkbox",{name:copy.links,exact:true})).toBeDisabled();
    await custom.uncheck();
    const search = page.locator('input[role="combobox"]');
    await search.fill(labels.serverBackups);
    await page.getByRole("option").filter({hasText:labels.serverBackups}).click();
    const summary = page.locator("#server-backup-schedule");
    await expect(summary).toBeFocused();
    if (!await summary.evaluate(el => el.parentElement!.hasAttribute("open"))) await summary.press("Enter");
    const schedule = page.getByRole("combobox",{name:copy.schedule,exact:true});
    await chooseOption(schedule,"1");
    await page.getByLabel(copy.time, {exact:true}).fill("06:45");
    const review = page.getByRole("button",{name:copy.review,exact:true});
    await review.press("Enter");
    const confirm = page.getByRole("alertdialog", {name:copy.confirm,exact:true});
    await expect(confirm).toContainText("06:45");
    await expect(confirm).toContainText(copy.prune.replace("{days}", "14"));
    await expect(confirm).toContainText(copy.everyone);
    await expect(confirm).toContainText(copy.chapterProgress);
    await expect(confirm.getByRole("button").first()).toBeFocused();
    if (["de","ru","ja"].includes(language)) await page.screenshot({path:info.outputPath("schedule-"+language+".png")});
    await page.keyboard.press("Escape");
    await expect(confirm).toHaveCount(0);
    await expect(review).toBeFocused();
    await expect(schedule).toHaveAttribute("data-value","1");
    await expect(page.locator("#backup-schedule")).toHaveAttribute("data-value","0");
    const cancel: Record<string,string> = { en:"Cancel", de:"Abbrechen", es:"Cancelar", fr:"Annuler", it:"Annulla", ja:"キャンセル", ko:"취소", pt:"Cancelar", ru:"Отмена", zh:"取消" };
    const note = page.getByLabel(copy.notesImport, {exact: true});
    await note.focus();
    await note.setInputFiles({name:"notes.json",mimeType:"application/json",buffer:Buffer.from("Private note text, invalid file")});
    await expect(page.getByText(copy.notesInvalid, {exact:true})).toBeVisible();
    await expect(page.getByText(/Private note text/)).toHaveCount(0);
    await expect(note).toBeFocused();
    const fixture = { format: "yomikura-notes", version: 1, notes: [{ mangaId: 10001, title:"[Demo] The Paper Garden", value:"Keep this draft private." }] };
    await note.setInputFiles({ name:"notes.json", mimeType:"application/json", buffer: Buffer.from(JSON.stringify(fixture)) });
    const noteReview = page.getByRole("alertdialog", {name:copy.notesQuestion,exact:true});
    await expect(noteReview).toContainText(copy.notesReview.replace("{count}", "1"));
    await expect(noteReview.getByRole("button", { name: cancel[language], exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(noteReview).toHaveCount(0);
    await expect(note).toBeFocused();
    const exported = page.waitForEvent("download");
    await page.getByRole("button",{name:copy.notesExport,exact:true}).click();
    const path = await (await exported).path();
    const {readFile} = await import("node:fs/promises");
    expect(JSON.parse(await readFile(path!, "utf8")).notes).toEqual([]);
    expect(writes).toEqual([]);
    expect(state.exports + state.validations + state.restores).toBe(0);
  });
}

test("backup views load only when needed and label saved data without sending it on Cancel", async ({context,page}) => {
  const state = await connectFixture(context, {language:"de"});
  const loads: string[] = [];
  page.on("request", request => {
    if (request.resourceType() === "script" && /\/(BackupSettingsPanel-|backup-[a-z]{2}-)/.test(request.url())) loads.push(request.url());
  });
  await page.goto("/settings/reader");
  const search = page.locator('input[role="combobox"]');
  await expect(search).toBeVisible();
  expect(loads).toEqual([]);
  const labels = (await import("../../src/locales/preferences/preferences-de")).default;
  const copy = (await import("../../src/locales/backup/backup-de")).default;
  await search.fill(labels.backupSchedule);
  await page.getByRole("option").filter({hasText:labels.backupSchedule}).click();
  await expect(page.locator("#backup-schedule")).toBeFocused();
  const saved = page.getByRole("region", {name:copy.saved});
  await expect(saved).toBeVisible();
  expect(loads.filter(url => url.includes("BackupSettingsPanel-"))).toHaveLength(1);
  expect(loads.filter(url => url.includes("/backup-de-"))).toHaveLength(1);
  const create = page.locator("button").filter({hasText:"Sicherung erstellen"});
  await create.click();
  await expect(saved.getByText(copy.match)).toBeVisible();
  const row = saved.getByRole("listitem");
  await row.getByRole("button",{name:copy.remove,exact:true}).click();
  const confirm = page.getByRole("alertdialog", {name:copy.removeTitle});
  await expect(confirm).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(row).toHaveCount(1);
  expect(state.exports).toBe(1);
  expect(state.validations + state.restores).toBe(0);
});

for(const [language,region,keep,missing,question] of [
  ["en","Restore recovery","Keep current library and resume","The original profile is no longer available. Check the address before changing ownership.","Keep the current library?"],
  ["de","Wiederherstellung prüfen","Aktuelle Bibliothek behalten und fortsetzen","Das ursprüngliche Profil ist nicht mehr verfügbar. Prüfe vor der Neuzuordnung die Adresse.","Aktuelle Bibliothek behalten?"],
  ["es","Revisión de restauración","Conservar biblioteca actual y reanudar","El perfil original ya no está disponible. Revisa la dirección antes de cambiar el propietario.","¿Conservar la biblioteca actual?"],
  ["fr","Suivi de restauration","Conserver la bibliothèque actuelle et reprendre","Le profil d’origine est indisponible. Vérifiez l’adresse avant de changer de propriétaire.","Conserver la bibliothèque actuelle ?"],
  ["it","Verifica ripristino","Mantieni libreria attuale e riprendi","Il profilo originale non è più disponibile. Controlla l’indirizzo prima di cambiare proprietario.","Mantenere la libreria attuale?"],
  ["ja","復元の確認","現在のライブラリを保持して再開","元のプロファイルは使えません。所有者の変更前にアドレスを確認してください。","現在のライブラリを保持しますか？"],
  ["ko","복원 검토","현재 서재 유지 후 재개","원래 프로필을 사용할 수 없습니다. 소유자를 변경하기 전에 주소를 확인하세요.","현재 서재를 유지할까요?"],
  ["pt","Revisão da restauração","Manter biblioteca atual e retomar","O perfil original não está disponível. Confira o endereço antes de mudar o proprietário.","Manter a biblioteca atual?"],
  ["ru","Проверка восстановления","Оставить текущую библиотеку и продолжить","Исходный профиль недоступен. Проверьте адрес перед сменой владельца.","Оставить текущую библиотеку?"],
  ["zh","恢复检查","保留当前书库并继续","原配置已不可用。更改所有者前请检查地址。","保留当前书库？"],
]) test("cancel restore ownership review without replay or unlocking · "+language,async({context,page},info)=>{
  await page.setViewportSize({width:1024,height:768});
  const state=await connectFixture(context,{language});
  const token="44444444-4444-4444-8444-444444444444";
  await page.addInitScript(({backend,marker,token})=>{
    localStorage.setItem("yomikura-library-restores-v1",JSON.stringify({[backend]:{
      profile:"removed",token,originalMarker:marker,
    }}));
  },{backend,marker:state.marker,token});
  await page.goto("/settings/backup");
  const panel=page.getByRole("region",{name:region,exact:true});
  const action=panel.getByRole("button",{name:keep,exact:true});
  await action.press("Enter");
  const review=page.getByRole("alertdialog",{name:question,exact:true});
  await expect(review).toContainText(missing);
  await expect(review).toContainText(backend);
  await expect(review.getByRole("button").first()).toBeFocused();
  if(language!=="en")await expect(review).not.toContainText(/Keep current library|Check that this|rr_/);
  if(["de","ja","ru"].includes(language))await page.screenshot({path:info.outputPath("restore-"+language+".png")});
  await page.keyboard.press("Escape");
  await expect(review).toHaveCount(0);
  await expect(action).toBeFocused();
  await expect(action).toBeEnabled();
  await page.evaluate(()=>{window.dispatchEvent(new Event("yomikura:quit-blocked"))});
  const notice=page.locator(".yomi-toast");
  await expect(notice).toHaveAttribute("role","status");
  await expect(notice).not.toContainText("quit_blocked");
  if(language!=="en")await expect(notice).not.toContainText("before quitting");
  await expect(action).toBeFocused();
  expect(await page.evaluate(server=>JSON.parse(localStorage.getItem("yomikura-library-restores-v1")!)[server].token,backend)).toBe(token);
  expect(state.restores).toBe(0);
  expect(state.exports).toBe(0);
});

test("restore decisions stay usable when the selected and fallback language files fail",async({context,page})=>{
  const state=await connectFixture(context,{language:"de"});
  const blocked=new Set<string>();
  await page.route(/\/reading-(de|en)-[^/]+\.js$/,route=>{
    blocked.add(route.request().url().includes("reading-de-")?"de":"en");
    return route.abort("failed");
  });
  await page.addInitScript(({backend,marker})=>{
    localStorage.setItem("yomikura-library-restores-v1",JSON.stringify({[backend]:{
      profile:"removed",token:"44444444-4444-4444-8444-444444444444",originalMarker:marker,
    }}));
  },{backend,marker:state.marker});
  await page.goto("/library");
  await expect.poll(()=>blocked.size).toBe(2);
  const panel=page.getByRole("region",{name:"Restore recovery"});
  const keep=panel.getByRole("button",{name:"Keep current library and resume"});
  await keep.press("Enter");
  const review=page.getByRole("alertdialog",{name:"Keep the current library?"});
  await expect(review).toContainText(backend);
  await expect(review.getByRole("button",{name:"Cancel",exact:true})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(keep).toBeFocused();
  await page.evaluate(()=>{window.dispatchEvent(new Event("yomikura:quit-blocked"))});
  await expect(page.locator(".yomi-toast")).toContainText("review the restore in Backups");
  expect(state.restores).toBe(0);
  expect(state.exports).toBe(0);
});


for(const [language,success,create] of [
  ["en", "Backup saved and verified on this device. Export started. Find the copy in Saved backups.", "Create & Download Backup"],
  ["de", "Sicherung lokal gespeichert und geprüft. Export gestartet. Die Kopie liegt unter Gespeicherte Sicherungen.", "Sicherung erstellen"],
  ["es", "Copia local guardada y verificada. Exportación iniciada. Consulta Copias guardadas.", "Crear copia"],
  ["fr", "Sauvegarde locale vérifiée. Export lancé. Retrouvez la copie dans les sauvegardes enregistrées.", "Créer une sauvegarde"],
  ["it", "Backup locale salvato e verificato. Esportazione avviata. La copia è nei backup salvati.", "Crea backup"],
  ["ja", "端末に保存して確認しました。エクスポートを開始しました。保存済みバックアップで確認できます。", "バックアップを作成"],
  ["ko", "기기에 저장하고 확인했습니다. 내보내기를 시작했습니다. 저장된 백업에서 확인하세요.", "백업 생성"],
  ["pt", "Backup local salvo e verificado. Exportação iniciada. Veja a cópia em Backups salvos.", "Criar backup"],
  ["ru", "Копия сохранена и проверена. Экспорт начат. См. сохранённые копии.", "Создать копию"],
  ["zh", "已保存并验证本地备份。已开始导出。请查看已保存的备份。", "创建备份"],
]) test("backup verification reports one local result · "+language,async({context,page})=>{
  const state=await connectFixture(context,{language});
  await page.goto("/settings/backup");
  const panel=page.locator("#backup-schedule");
  await expect(panel).toBeVisible();
  await page.getByRole("button",{name:create,exact:true}).click();
  await expect(page.getByText(success,{exact:true})).toHaveCount(1);
  expect(state.exports).toBe(1);
  expect(state.restores).toBe(0);
});

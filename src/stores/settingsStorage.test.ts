// @vitest-environment happy-dom
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { createSettingsStorage } from "./settingsStorage";
import { useSettingsStore } from "./useSettingsStore";
const fs = vi.hoisted(() => ({ files: new Map<string, string>(), exists: vi.fn(), write: vi.fn(), remove: vi.fn(), read: vi.fn(), rename: vi.fn() }));
vi.mock("@tauri-apps/plugin-fs", () => ({ BaseDirectory: { AppConfig: 13 }, exists: fs.exists, mkdir: vi.fn(), writeTextFile: fs.write, remove: fs.remove, readTextFile: fs.read, rename: fs.rename }));
const snapshot = (serverBaseUrl: string) => JSON.stringify({ state: { serverBaseUrl }, version: 0 });
const old = snapshot("https://old.example");
const current = snapshot("https://current.example");

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  fs.files.clear();
  fs.exists.mockImplementation(async (name: string) => !name || fs.files.has(name));
  fs.write.mockImplementation(async (name: string, value: string) => { fs.files.set(name, value); });
  fs.read.mockImplementation(async (name: string) => fs.files.get(name));
  fs.remove.mockImplementation(async (name: string) => { fs.files.delete(name); });
  fs.rename.mockImplementation(async (from: string, to: string) => {
    fs.files.set(to, fs.files.get(from)!);
    fs.files.delete(from);
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each([
  { native: true, profile: "local", managed: "local", expected: "disconnected" },
  { native: true, profile: "default", managed: null, expected: "disconnected" },
  { native: true, profile: "remote", managed: "local", expected: "disconnected" },
  { native: false, profile: "local", managed: "local", expected: "connected" },
])("waits for a new connection check on desktop startup ($profile, native=$native)", async ({ native, profile, managed, expected }) => {
  vi.stubGlobal("isTauri", native);
  localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: {
    serverBaseUrl: profile === "remote" ? "https://library.example" : "http://127.0.0.1:4567",
    serverDataPath: "C:/Fixture/library",
    activeProfileId: profile,
    managedLibraryProfileId: managed,
    connectionStatus: "connected",
  } }));
  await useSettingsStore.persist.rehydrate();
  expect(useSettingsStore.getState().connectionStatus).toBe(expected);
});

it("prefers the retained current copy over a stale native file after a failed mirror", async () => {
  localStorage.setItem("settings", current);
  fs.files.set("settings.json", old);
  expect(await createSettingsStorage(() => true).getItem("settings")).toBe(current);
  expect(fs.read).not.toHaveBeenCalled();
});

it.each([null, '{"state":', '{"state":{"serverBaseUrl":3}}'])("recovers verified native settings when the local copy is missing or invalid (%s)", async (local) => {
  if (local !== null) localStorage.setItem("settings", local);
  fs.files.set("settings.json", current);
  expect(await createSettingsStorage(() => true).getItem("settings")).toBe(current);
  expect(localStorage.getItem("settings")).toBe(current);
});

it("does not import invalid settings or an uncommitted mirror write", async () => {
  localStorage.setItem("settings", '{"state":');
  fs.files.set("settings.json", '{"state":[]}');
  fs.files.set("settings.json.pending", current);
  expect(await createSettingsStorage(() => true).getItem("settings")).toBeNull();
  expect(localStorage.getItem("settings")).toBe('{"state":');
});

it("returns to connection setup after both desktop settings copies fail", async () => {
  vi.stubGlobal("isTauri", true);
  localStorage.setItem("yomikura-settings", '{"state":');
  fs.files.set("yomikura-settings.json", '{"state":[]}');
  fs.files.set("yomikura-settings.json.pending", old);
  await useSettingsStore.persist.rehydrate();
  expect(useSettingsStore.getState()).toMatchObject({ serverBaseUrl: "", serverDataPath: "", connectionStatus: "disconnected" });
  await useSettingsStore.persist.rehydrate();
  expect(useSettingsStore.getState().serverBaseUrl).toBe("");
});

it("reads a previous Windows settings mirror with a UTF-8 BOM", async () => {
  fs.files.set("settings.json", `\uFEFF${current}`);
  expect(await createSettingsStorage(() => true).getItem("settings")).toBe(current);
});

it("does not replace settings that changed while native recovery was being read", async () => {
  fs.files.set("settings.json", old);
  fs.read.mockImplementationOnce(async () => {
    localStorage.setItem("settings", current);
    return old;
  });
  expect(await createSettingsStorage(() => true).getItem("settings")).toBe(current);
  expect(localStorage.getItem("settings")).toBe(current);
});
it("serializes native mirrors while retaining the newest value immediately", async () => {
  let release!: () => void; const held = new Promise<void>((resolve) => { release = resolve; });
  fs.write.mockImplementationOnce(async (name: string, value: string) => { await held; fs.files.set(name, value); });
  const store = createSettingsStorage(() => true); const a = store.setItem("settings", old), b = store.setItem("settings", current);
  expect(localStorage.getItem("settings")).toBe(current); await vi.waitFor(() => expect(fs.write).toHaveBeenCalledTimes(1)); release(); await Promise.all([a, b]); expect(fs.files.get("settings.json")).toBe(current);
});

it("drains the native settings mirror and holds further writes during a wipe", async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  fs.write.mockImplementationOnce(async (name: string, value: string) => {
    await held;
    fs.files.set(name, value);
  });
  const store = createSettingsStorage(() => true);
  const first = store.setItem("settings", old);
  const pause = store.pauseWrites();
  await store.setItem("settings", current);
  expect(localStorage.getItem("settings")).toBe(old);
  expect(fs.files.has("settings.json")).toBe(false);
  release();
  const resume = await pause;
  await first;
  expect(fs.files.get("settings.json")).toBe(old);
  resume();
  await store.setItem("settings", current);
  expect(fs.files.get("settings.json")).toBe(current);
});
it("keeps local settings and the last committed mirror after a partial staged write", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  fs.files.set("settings.json", old);
  fs.write.mockImplementationOnce(async (name: string) => { fs.files.set(name, '{"state":'); });
  const store = createSettingsStorage(() => true);
  await store.setItem("settings", current);
  expect(await store.getItem("settings")).toBe(current);
  expect(fs.rename).not.toHaveBeenCalled();
  expect(fs.files.get("settings.json")).toBe(old);
});
it("reports failure before mirroring if the authoritative storage write fails", async () => { vi.stubGlobal("localStorage", { setItem: () => { throw new Error("quota"); } }); await expect(createSettingsStorage(() => true).setItem("settings", "UNSAVED")).rejects.toThrow("quota"); expect(fs.write).not.toHaveBeenCalled(); });
it("retains a clear tombstone when native file deletion fails", async () => { fs.files.set("settings.json", old); fs.remove.mockRejectedValue(new Error("permission denied")); const store = createSettingsStorage(() => true); await expect(store.removeItem("settings")).rejects.toThrow("permission denied"); expect(await store.getItem("settings")).toBe("null"); expect(fs.read).not.toHaveBeenCalled(); });

it("rejects an unusable profile before consulting the committed mirror", async () => {
  localStorage.setItem("settings",JSON.stringify({state:{profiles:[null]}}));
  fs.files.set("settings.json",current);
  expect(await createSettingsStorage(()=>true).getItem("settings")).toBe(current);
  expect(localStorage.getItem("settings")).toBe(current);
});
it("does not replace a damaged web profile with startup defaults",async()=>{
  const storage=createSettingsStorage(()=>false);
  localStorage.setItem("settings","{");
  expect(await storage.getItem("settings")).toBeNull();
  expect(storage.needsConnectionSetup()).toBe(true);
  await storage.setItem("settings",snapshot(""));
  expect(localStorage.getItem("settings")).toBe("{");
  await storage.setItem("settings",current);
  expect(localStorage.getItem("settings")).toBe(current);
});

it("keeps the damaged-copy guard after a failed configuration write",async()=>{
  const storage=createSettingsStorage(()=>false);
  localStorage.setItem("settings","{");
  await storage.getItem("settings");
  const denied = vi.fn(() => { throw Error("full"); });
  vi.stubGlobal("localStorage",{setItem:denied});
  await expect(storage.setItem("settings",current)).rejects.toThrow("full");
  expect(denied).toHaveBeenCalledOnce();
  vi.unstubAllGlobals();
  await storage.setItem("settings",snapshot(""));
  expect(localStorage.getItem("settings")).toBe("{");
});

it.each(["local","mirror","during read"])("preserves an unsupported settings version in the %s",async(source)=>{
  const future=JSON.stringify({version:1,state:{serverBaseUrl:"https://future.example",unknown:true}});
  const storage=createSettingsStorage(()=>true);
  const mirror=source==="mirror"?future:old;
  fs.files.set("settings.json",mirror);
  if(source==="local")localStorage.setItem("settings",future);
  if(source==="during read")fs.read.mockImplementationOnce(async()=>{
    localStorage.setItem("settings",future);
    return old;
  });
  await expect(storage.getItem("settings")).rejects.toThrow();
  await storage.setItem("settings",current);
  expect(localStorage.getItem("settings")).toBe(source==="mirror"?null:future);
  expect(fs.files.get("settings.json")).toBe(mirror);
  expect(fs.write).not.toHaveBeenCalled();
  if(source==="local")expect(fs.read).not.toHaveBeenCalled();
});

it.each([undefined,null])("refuses to invent an address for a live profile (%s)",async serverBaseUrl=>{
  const saved=JSON.stringify({version:0,state:{activeProfileId:"remote",serverBaseUrl,profiles:[{id:"remote",url:"https://other.example"}]}});
  localStorage.setItem("settings",saved);
  fs.files.set("settings.json",old);
  const store=createSettingsStorage(()=>true);
  await expect(store.getItem("settings")).rejects.toThrow();
  await store.setItem("settings",current);
  expect(localStorage.getItem("settings")).toBe(saved);
  expect(fs.read).not.toHaveBeenCalled();
  expect(fs.write).not.toHaveBeenCalled();
});

it.each([{mockMode:true,activeProfileId:"demo"},{serverBaseUrl:"https://old.example"}])("accepts supported unversioned settings",async state=>{
  const saved=JSON.stringify({state});
  localStorage.setItem("settings",saved);
  expect(await createSettingsStorage(()=>false).getItem("settings")).toBe(saved);
});

it.each(["valid","future","tombstone"])("rechecks local settings when a native file is absent · %s",async mode=>{
  const saved=mode==="valid"?current:mode==="tombstone"?"null":JSON.stringify({state:{},version:1});
  fs.exists.mockImplementationOnce(async()=>{
    localStorage.setItem("settings",saved);
    return false;
  });
  const storage=createSettingsStorage(()=>true);
  if(mode==="future"){
    await expect(storage.getItem("settings")).rejects.toThrow("settings_version");
    await storage.setItem("settings",old);
  }else expect(await storage.getItem("settings")).toBe(saved);
  expect(localStorage.getItem("settings")).toBe(saved);
  expect(fs.write).not.toHaveBeenCalled();
});

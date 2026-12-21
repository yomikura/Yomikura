// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { useProgressSynchronization } from "./useProgressSynchronization";

vi.mock("../stores/useSettingsStore", () => ({
  useSettingsStore: Object.assign((select = (s: unknown) => s) =>
    select({serverBaseUrl:"http://localhost", mockMode:false, hasHydrated:true}),
    {getState:()=>({connectionStatus:"connected"})})
}));
vi.mock("../api/suwayomi/backendIdentity",()=>({progressBackend:()=>({key:"demo-endpoint",libraryId:"replacement"})}));
vi.mock("../api/suwayomi/librarySession",()=>({LIBRARY_SESSION_EVENT:"session", rememberedLibrary:()=>({marker:"replacement"})}));
vi.mock("../api/suwayomi/progressStorage",()=>({PROGRESS_CHANGED_EVENT:"progress-change"}));
vi.mock("../api/suwayomi/progressSync",()=>({synchronizeProgress:async()=>{}}));
vi.mock("../api/suwayomi/trackingSync",()=>({synchronizeTracking:async()=>{}}));
vi.mock("../stores/useDownloadStore",()=>({}));
vi.mock("../api/suwayomi/chapterState",()=>({}));

it("keeps a replacement library warning when a pending snapshot arrives after the conflict", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const client = new QueryClient();
  let release!: (value: string) => void;
  const pending = new Promise<string>(resolve => {release=resolve});
  const queryKey=["progress-sync","demo-endpoint","replacement"];
  const snapshot=vi.fn().mockReturnValueOnce(pending).mockResolvedValue("blocked");
  const container=document.createElement("div");
  const root=createRoot(container);
  function Status() {
    useProgressSynchronization();
    useQuery({queryKey, queryFn:snapshot});
    return null;
  }
  const signal=(backendKey:string)=>window.dispatchEvent(new CustomEvent("progress-change",{detail:{backendKey,kind:"error"}}));
  try {
    await act(async()=>root.render(<QueryClientProvider client={client}><Status/></QueryClientProvider>));
    expect(snapshot).toHaveBeenCalledTimes(1);
    signal("unrelated");
    expect(snapshot).toHaveBeenCalledTimes(1);
    await act(async () => {
      signal("demo-endpoint");
      release("pending");
      await vi.waitFor(()=>expect(client.getQueryData(queryKey)).toBe("blocked"));
    });
    expect(snapshot).toHaveBeenCalledTimes(2);
  } finally {
    act(()=>root.unmount());
    client.clear();
    vi.unstubAllGlobals();
  }
});

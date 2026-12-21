import english from "../../locales/preferences/preferences-en";
import { managedProfileId, useSettingsStore } from "../../stores/useSettingsStore";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { pendingLibraryRestore, tryBeginDesktopMaintenance } from "../../api/suwayomi/restoreIdentity";
import { validateServerBaseUrl } from "../../config/server";

export const restartManagedAfterReset = "yomikura:restart-after-reset";

export class ResetError extends Error {
  constructor(readonly key: keyof typeof english) {
    super(english[key]);
  }
}

// Probe write access without replacing the current settings or stopping the server.
function checkStorage() {
  const key = "yomikura-reset-probe-" + crypto.randomUUID();
  try {
    localStorage.setItem(key, "ready");
    if (localStorage.getItem(key) !== "ready") throw Error();
    localStorage.removeItem(key);
  } catch { throw new ResetError("resetStorage"); }
}

type Settings = ReturnType<typeof useSettingsStore.getState>;
export async function runSettingsReset(original: Settings, stop: () => Promise<void>, reset: () => void | Promise<void>) {
  const check = () => {
    const current = useSettingsStore.getState();
    if (current.activeProfileId !== original.activeProfileId || current.serverBaseUrl !== original.serverBaseUrl ||
        current.profiles !== original.profiles || current.mockMode !== original.mockMode ||
        current.serverDataPath !== original.serverDataPath || managedProfileId(current) !== managedProfileId(original)) {
      throw new ResetError("resetChanged");
    }
    const managed = current.profiles.find(p => p.id === managedProfileId(current));
    if ([current.serverBaseUrl, managed?.url ?? ""].some(url => validateServerBaseUrl(url).valid && pendingLibraryRestore(url))) {
      throw new ResetError("resetRestore");
    }
  };
  const release = tryBeginDesktopMaintenance("reset");
  if (!release) throw new ResetError("resetBusy");
  let paused = false;
  try {
    check();
    checkStorage();
    paused = true;
    await useDownloadStore.getState().pauseForShutdown({requireCheckpoint:true}).catch(() => {
      throw new ResetError("resetDownloads");
    });
    check();
    checkStorage();
    await stop();
    try {
      check();
      await reset();
    } catch (error) {
      const current = useSettingsStore.getState();
      if (current.activeProfileId === original.activeProfileId && managedProfileId(current) === original.activeProfileId &&
          current.serverDataPath === original.serverDataPath && current.serverBaseUrl === original.serverBaseUrl) {
        window.dispatchEvent(new Event(restartManagedAfterReset));
      }
      throw error;
    }
    paused = false;
  } finally {
    release();
    if (paused) await useDownloadStore.getState().restoreDownloadJobs().catch(() => {
      throw new ResetError("resetReview");
    });
  }
}

// Verify the authoritative local snapshot before publishing the change. A
// denied write must not disconnect the profile or navigate away from Settings.
export async function commitReset(all: boolean) {
  const base = all ? useSettingsStore.getInitialState() : useSettingsStore.getState();
  const next = {
    ...base, hasHydrated:true, connectionStatus:"disconnected" as const, errorMessage:"",
    mockMode:false, serverBaseUrl:"", activeProfileId:"", serverDataPath:"",
    managedLibraryProfileId:null, portableMode:false, portableReturnPath:null,
  };
  const {name,version,partialize} = useSettingsStore.persist.getOptions();
  try {
    if (!name || !partialize) throw Error();
    const snapshot = JSON.stringify({state:partialize(next),version:version ?? 0});
    localStorage.setItem(name, snapshot);
    if (localStorage.getItem(name) !== snapshot) throw Error();
    // The normal store update also queues the ordered native recovery mirror.
    await useSettingsStore.setState(next);
  } catch {
    throw new ResetError("resetUnknown");
  }
  if (all) {
    void import("../../api/suwayomi/cleanupStorage").then(({cancelCleanupJobs})=>cancelCleanupJobs()).catch(()=>undefined);
    try { localStorage.removeItem("yomikura-compact-rail"); } catch { /* Optional layout hint. */ }
  }
}

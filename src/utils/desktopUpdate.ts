import type { DownloadEvent, Update } from "@tauri-apps/plugin-updater";
import { pendingLibraryRestore, tryBeginDesktopMaintenance } from "../api/suwayomi/restoreIdentity";
import { UpdateDownloadCheckpointError, type UpdatePhase } from "./updateFailure";

const DOWNLOAD_CHECKPOINT_TIMEOUT_MS = 15_000;

async function waitForDownloadCheckpoint(checkpoint: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Download checkpoint did not settle within 15 seconds.")), DOWNLOAD_CHECKPOINT_TIMEOUT_MS);
  });
  try {
    await Promise.race([checkpoint, deadline]);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new UpdateDownloadCheckpointError(message);
  } finally {
    clearTimeout(timer);
  }
}

export type UpdateBlock = "restore" | "update";

export async function checkStableDesktopUpdate(): Promise<Update | null> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { Update } = await import("@tauri-apps/plugin-updater");
  const offer = await invoke<ConstructorParameters<typeof Update>[0] | null>("check_stable_desktop_update");
  if (!offer) return null;
  const update = new Update(offer);
  const channel = update.rawJson?.channel;
  if (update.version.split("+", 1)[0].includes("-") || update.rawJson?.prerelease === true
    || channel !== undefined && channel !== "stable") {
    await update.close().catch(() => undefined);
    return null;
  }
  return update;
}

export type UpdateProgress = {
  step: "download" | "verify" | "install" | "restart";
  loaded: number;
  total?: number;
};

// The download callback is per chunk. Coalesce updates without assuming
// a Content-Length, or accepting a late event after the handoff.
export function trackTransfer(show: (value: UpdateProgress) => void) {
  let loaded = 0, last = -1;
  let total: number | undefined;
  let finished = false;
  const publish = (step: UpdateProgress["step"]) => show({step, loaded, total});
  return {
    event(event: DownloadEvent) {
      if (finished) return;
      if (event.event === "Finished") {
        finished = true;
        publish("verify");
      } else if (event.event === "Started") {
        const size = event.data.contentLength;
        total = size && Number.isSafeInteger(size) && size > 0 ? size : undefined;
        loaded = 0;
        last = -1;
        publish("download");
      } else {
        const bytes = event.data.chunkLength;
        if (!Number.isSafeInteger(bytes) || bytes < 0 || !Number.isSafeInteger(loaded + bytes)) return;
        loaded += bytes;
        if (total && loaded > total) total = undefined;
        const position = total ? Math.floor(1000 * loaded / total) : Math.floor(loaded / 262144);
        if (position === last) return;
        last = position;
        publish("download");
      }
    },
    advance(phase: UpdatePhase) {
      finished = true;
      publish(phase === "restarting" ? "restart" : "install");
    },
  };
}

export async function installDesktopUpdate(
  update: Pick<Update, "download" | "install">,
  onPhase: (phase: UpdatePhase) => void,
  onProgress?: (event: DownloadEvent) => void,
): Promise<UpdateBlock | null> {
  const release = tryBeginDesktopMaintenance("update");
  if (!release) return "update";
  let recover: (() => Promise<void>) | undefined;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const hasPendingRestore = async () => {
      const port = await invoke<number | null>("owned_backend_port");
      return port !== null && ["127.0.0.1", "localhost"].some((host) => pendingLibraryRestore(`http://${host}:${port}`));
    };
    if (await hasPendingRestore()) return "restore";
    await update.download(onProgress);
    // Finished is emitted before signature verification. Only the resolved
    // download tells us that preparation for the installer may begin.
    onPhase("installing");
    // Windows can exit as soon as install starts. Keep this check on the
    // same side of that boundary as the restore journal and update lock.
    if (await hasPendingRestore()) return "restore";
    const { useDownloadStore } = await import("../stores/useDownloadStore");
    // Cache Storage writes cannot be aborted. If one hangs, leave the current
    // process and its verified checkpoint intact and refuse native handoff.
    await waitForDownloadCheckpoint(useDownloadStore.getState().pauseForShutdown({ requireCheckpoint: true }));
    if (await hasPendingRestore()) return "restore";
    recover = () => useDownloadStore.getState().restoreDownloadJobs();
    await update.install();
    onPhase("restarting");
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
    return null;
  } finally {
    // The queue refuses to start while the updater owns maintenance. A real
    // handoff exits the app. Recover only after a settled, verified checkpoint.
    release();
    if (recover) void recover().catch(() => console.warn("Reopen Downloads to resume the device queue."));
  }
}

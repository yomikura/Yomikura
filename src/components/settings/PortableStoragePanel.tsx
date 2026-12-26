import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { isManagedLoopbackAddress, sameLibraryFolder } from "../../api/suwayomi/managedLibraryLocations";
import { pendingLibraryRestore, tryBeginDesktopMaintenance } from "../../api/suwayomi/restoreIdentity";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useDeviceCopy } from "../../locales/device/useDeviceCopy";
import { useFeedback } from "../ui/FeedbackProvider";

export default function PortableStoragePanel() {
  const { t, copy } = useDeviceCopy();
  const { confirm, notify } = useFeedback();
  const [busy, setBusy] = useState(false);
  const { activeProfileId, managedLibraryProfileId, profiles, serverDataPath, portableMode, portableReturnPath, mockMode } = useSettingsStore();
  const localProfile = profiles.find(({ id }) => id === managedLibraryProfileId);
  const canSwitch = !mockMode && !!serverDataPath && localProfile?.id === activeProfileId
    && isManagedLoopbackAddress(localProfile.url.replace(/\/+$/, ""));
  const portableFolder = useQuery({
    queryKey: ["portable-library-folder"],
    enabled: canSwitch,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      return invoke<string>("get_portable_data_path");
    },
  });
  // Older versions could turn the switch off while still using this folder.
  const inPortableFolder = portableMode || !!portableFolder.data && sameLibraryFolder(serverDataPath, portableFolder.data);

  const switchFolder = async (trigger: HTMLButtonElement) => {
    if (!canSwitch || busy) return;
    setBusy(true);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const portablePath = portableFolder.data ?? await invoke<string>("get_portable_data_path");
      const returning = portableMode || sameLibraryFolder(serverDataPath, portablePath);
      const destination = returning
        ? portableReturnPath ?? await invoke<string | null>("select_directory")
        : portablePath;
      if (!destination) return;
      if (sameLibraryFolder(serverDataPath, destination)) throw new Error(copy.folder_different);
      await invoke("validate_library_folder", { dataPath: destination });
      const label = returning ? copy.folder_returnConfirm : copy.folder_use;
      if (!await confirm({
        title: returning ? copy.folder_returnQ : copy.folder_useQ,
        detail: "\u2066" + destination + "\u2069\n" + copy.folder_detail,
        returnFocus: trigger,
        confirmLabel: label,
      })) return;

      const release = tryBeginDesktopMaintenance("storage");
      if (!release) throw new Error(copy.folder_wait);
      try {
        const port = await invoke<number | null>("owned_backend_port");
        const selected = useSettingsStore.getState();
        if (selected.activeProfileId !== activeProfileId || selected.managedLibraryProfileId !== managedLibraryProfileId
          || selected.serverDataPath !== serverDataPath || selected.portableMode !== portableMode || selected.mockMode) {
          throw new Error(copy.folder_changed);
        }
        if (pendingLibraryRestore(selected.serverBaseUrl) || port !== null && ["127.0.0.1", "localhost"].some((host) => pendingLibraryRestore("http://" + host + ":" + port))) {
          throw new Error(copy.folder_paused);
        }
        await invoke("stop_backend");
        // A profile switch while the native process was stopping must not reassign it.
        const current = useSettingsStore.getState();
        if (current.activeProfileId !== activeProfileId || current.serverDataPath !== serverDataPath) {
          throw new Error(copy.folder_changed);
        }
        current.setServerDataPath(destination, { portableMode: !returning, portableReturnPath: returning ? null : serverDataPath });
      } finally {
        release();
      }
    } catch (error) {
      notify(error instanceof Error && error.message ? error.message : copy.folder_failed, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="border-t border-white/10 pt-6" aria-labelledby="portable-storage-title">
      <h3 id="portable-storage-title" className="text-sm font-semibold text-slate-200">{t("portable_mode")}</h3>
      <p className="mt-1 text-xs leading-5 text-slate-400">{copy.folder_intro}</p>
      {serverDataPath && <p className="mt-2 break-all text-xs text-slate-300">{copy.folder_folder} <bdi className="font-mono">{serverDataPath}</bdi></p>}
      {portableReturnPath && inPortableFolder && <p className="mt-1 break-all text-xs text-slate-300">{copy.folder_previous} <bdi className="font-mono">{portableReturnPath}</bdi></p>}
      {!canSwitch ? (
        <p className="mt-3 text-xs text-slate-400">{copy.folder_open}</p>
      ) : (
        <button type="button" disabled={portableFolder.isLoading} aria-disabled={busy || portableFolder.isLoading} className="yomi-button yomi-button-secondary mt-3" onClick={event => void switchFolder(event.currentTarget)}>
          {inPortableFolder ? portableReturnPath ? copy.folder_back : copy.folder_pick : copy.folder_use}
        </button>
      )}
    </section>
  );
}

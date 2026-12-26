import { useSettingsStore } from "../../stores/useSettingsStore";
import { normalizeCacheServerUrl } from "./offlineCache";
import { backupOwner } from "./backupOwner";
import { replaceLibraryIdentity } from "./libraryIdentity";
import { rememberedLibrary, rememberLibrary } from "./librarySession";
import { assertDeviceDataAddress, assertManagedEngineSession } from "./managedLibraryLocations";
import { checkRestoreCanStart, pendingLibraryRestore, withRestoreLock } from "./restoreIdentity";

// Capture consent before opening the dialog. Never adopt a newer marker just
// because it is present on both the server and device when the dialog closes.
export function reviewLibrarySeparation(server: string) {
  const expected = rememberedLibrary(server);
  if (!expected) throw new Error("Missing library identity");
  const owner = backupOwner();
  const check = () => {
    const state = useSettingsStore.getState();
    if (state.connectionStatus !== "connected" || state.mockMode ||
        normalizeCacheServerUrl(state.serverBaseUrl) !== server || backupOwner() !== owner ||
        rememberedLibrary(server)?.marker !== expected.marker || pendingLibraryRestore(server)) {
      throw new Error("Review required");
    }
    checkRestoreCanStart();
    assertDeviceDataAddress(server, expected.marker);
  };
  check();
  return () => withRestoreLock(async () => {
    check();
    await assertManagedEngineSession(server);
    check();
    // Suwayomi has no atomic compare-and-set. Recheck local ownership after
    // the server check and again before publishing the verified replacement.
    const identity = await replaceLibraryIdentity(server, expected, check);
    check();
    rememberLibrary(server, identity);
  });
}

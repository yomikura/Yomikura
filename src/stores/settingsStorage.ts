import type { StateStorage } from "zustand/middleware";

export class SettingsIssue extends Error {
  constructor(readonly reason: "settings_version" | "settings_endpoint") { super(reason); }
}

function isProfile(profile: { id?: unknown; url?: unknown } | null) {
  return typeof profile?.id === "string" && typeof profile.url === "string";
}

/** The synchronous local copy is authoritative; the native file is an ordered recovery mirror. */
export function createSettingsStorage(native: () => boolean): StateStorage & {
  needsConnectionSetup: () => boolean;
  pauseWrites: () => Promise<() => void>;
} {
  let writes: Promise<void> = Promise.resolve();
  let unreadable = false;
  let paused = false;
  // A newer snapshot must not be passed to Zustand (which drops unknown
  // versions), repaired from an older mirror or overwritten with defaults.
  let incompatible = false;
  function isSettingsSnapshot(value: string) {
    let data;
    try { data = JSON.parse(value); } catch { return false; }
    const state = data?.state;
    const newer = data?.version !== undefined && data.version !== 0;
    if (newer || (state && state.mockMode !== true && state.serverBaseUrl == null &&
        (state.activeProfileId || (Array.isArray(state.profiles) && state.profiles.some(isProfile)) || state.serverDataPath))) {
      incompatible = true;
      throw new SettingsIssue(newer ? "settings_version" : "settings_endpoint");
    }
    return !!state && typeof state === "object" && !Array.isArray(state)
      && (state.serverBaseUrl == null || typeof state.serverBaseUrl === "string")
      && (state.profiles == null || Array.isArray(state.profiles) && state.profiles.every(isProfile));
  }
  const enqueue = (work: () => Promise<void>) => { const operation = writes.catch(() => undefined).then(work); writes = operation.catch(() => undefined); return operation; };
  return {
    needsConnectionSetup: () => unreadable,
    pauseWrites: async () => {
      paused = true;
      await writes;
      return () => { paused = false; };
    },
    getItem: async (name) => {
      incompatible = false;
      unreadable = false;
      const readLocal = () => localStorage.getItem(name)?.replace(/^\uFEFF/, "") ?? null;
      const usable = (text: string | null) => text === "null" || (text !== null && isSettingsSnapshot(text));
      const local = readLocal();
      if (usable(local)) return local;
      unreadable = local !== null;
      if (!native()) return null;

      let mirror: string | null = null;
      try {
        mirror = await (await import("./settingsMirror")).readMirror(name);
      } catch (error) {
        unreadable = true;
        console.warn("Native settings recovery copy could not be read.", error);
      }
      // A peer may have published a complete snapshot or reset the profile
      // while the native read was pending, including when no file exists.
      const current = readLocal();
      if (usable(current)) {
        unreadable = false;
        return current;
      }
      if (current !== local) {
        unreadable = true;
        return null;
      }
      if (mirror !== null) {
        unreadable = true;
        if (isSettingsSnapshot(mirror)) {
          localStorage.setItem(name, mirror);
          unreadable = false;
          return mirror;
        }
      }
      return null;
    },
    setItem: async (name, value) => {
      if (paused || incompatible) return;
      if (unreadable) {
        // Hydration and setup previews can both publish defaults. Do not
        // overwrite an unreadable copy with an unconfigured startup state.
        const next = JSON.parse(value).state;
        if (!next?.serverBaseUrl && !next?.serverDataPath && !next?.mockMode) return;
      }
      localStorage.setItem(name, value);
      unreadable = false;
      if (native()) await enqueue(async () => {
        await (await import("./settingsMirror")).writeMirror(name, value);
      }).catch((error) => console.warn("Settings are retained locally; the native recovery copy could not be updated.", error));
    },
    removeItem: async (name) => {
      // A tombstone prevents a failed native removal from restoring old settings.
      if (!native()) { localStorage.removeItem(name); return; }
      localStorage.setItem(name, "null");
      await enqueue(async () => {
        await (await import("./settingsMirror")).removeMirror(name);
      });
    },
  };
}

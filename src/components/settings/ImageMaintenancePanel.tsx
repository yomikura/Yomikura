import { useTranslation } from "../../hooks/useTranslation";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { currentAuthRevision, subscribeDesktopAuth, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { useState } from "react";
import { createGraphqlClient } from "../../api/graphql/client";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { useFeedback } from "../ui/FeedbackProvider";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
export function ImageMaintenancePanel() {
  const backend = useProgressBackend();
  const profile = useSettingsStore(state => state.activeProfileId);
  const connected = useSettingsStore(state => state.connectionStatus === "connected");
  const auth = useDesktopAuthRevision();
  return backend ? <ImageMaintenance key={JSON.stringify([backend.key,backend.libraryId,profile,auth,connected])} backend={backend} profile={profile} auth={auth} connected={connected} /> : null;
}
function ImageMaintenance({ backend, profile, auth, connected }: { backend: ProgressBackend;profile:string;auth:number;connected:boolean }) {
  const available = connected && !backend.isDemo && !!backend.libraryId;
  const current = () => {
    const state = useSettingsStore.getState();
    return available && state.connectionStatus === "connected" && profile === state.activeProfileId &&
      auth === currentAuthRevision() && isSelectedLibrary(backend);
  };
  const { t } = useTranslation();
  const { confirm } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<"maint_done" | "maint_refreshed" | "maint_error">();
  const clear = async (covers: boolean) => {
    if (busy || !current() || !await confirm({
      title: t(covers ? "maint_coversQ" : "maint_clearQ"),
      detail: t(covers ? "maint_coversInfo" : "maint_clearInfo"),
      confirmLabel: t(covers ? "maint_refresh" : "maint_clear"),
    })) return;
    if (!current()) return;
    const controller = new AbortController();
    const check = () => { if (!current()) controller.abort(); };
    const unsubscribe = useSettingsStore.subscribe(check);
    const unsubscribeAuth = subscribeDesktopAuth(check);
    setBusy(true); setMessage(undefined);
    try {
      const id = crypto.randomUUID(), result = (await createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live").ClearTemporaryLibraryImages({ input: { clientMutationId: id, cachedPages: !covers, cachedThumbnails: true, downloadedThumbnails: covers } }, undefined, AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]))).clearCachedImages;
      // Stock returns null for skipped targets. A wider cleanup is never a match.
      const matches = (value: boolean | null | undefined, requested: boolean) =>
        requested ? value === true : value === null || value === false;
      if (result.clientMutationId !== id || result.cachedThumbnails !== true ||
          !matches(result.downloadedThumbnails,covers) || !matches(result.cachedPages,!covers)) throw Error("Unconfirmed cleanup");
      if (current()) setMessage(covers ? "maint_refreshed" : "maint_done");
    } catch {
      if (current()) setMessage("maint_error");
    } finally {
      unsubscribe();
      unsubscribeAuth();
      setBusy(false);
    }
  };
  return <section className="yomi-reader-preferences" aria-labelledby="image-maintenance-title">
    <h2 id="image-maintenance-title">{t("maint_title")}</h2>
    <p>{t(available ? "maint_intro" : "maint_connect")}</p>
    <div className="mt-4 flex flex-wrap gap-3">
      {[false,true].map(covers => <button key={String(covers)} type="button"
        className="yomi-button yomi-button-secondary" disabled={!available} aria-disabled={busy || !available}
        onClick={() => void clear(covers)}>{t(covers ? "maint_covers" : "maint_temp")}</button>)}
    </div>
    {(busy || message) && <p role="status" className="!mb-0 mt-3 text-xs">{t(message ?? "maint_pending")}</p>}
  </section>;
}

import {usePreferenceCopy,interpolate} from "../../locales/preferences/usePreferenceCopy";
import {useTranslation} from "../../hooks/useTranslation";
import { SettingsLink } from "../SettingsLink";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createGraphqlClient } from "../../api/graphql/client";
import { progressBackend, type ProgressBackend } from "../../api/suwayomi/backendIdentity";
import type { PartialSettingsTypeInput } from "../../api/graphql/generated/graphql";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import type { DownloadExperience } from "../../stores/downloadExperience";
import { isUnmetered } from "../../api/suwayomi/networkPolicy";
import { useConnectionInformation } from "../../hooks/useConnectionInformation";
import { canSaveBrowserChapters } from "../../stores/useDownloadStore";
import { ThemedSelect } from "../ui/ThemedSelect";
import { CleanupSettingsPanel } from "./CleanupSettingsPanel";

type LibraryDownloadPatch = Pick<PartialSettingsTypeInput, "downloadAsCbz" | "maxSourcesInParallel" | "autoDownloadNewChapters" | "autoDownloadNewChaptersLimit" | "excludeEntryWithUnreadChapters" | "autoDownloadIgnoreReUploads">;
const stillSelected = (backend: ProgressBackend) => { try { const state = useSettingsStore.getState(); return progressBackend(state.serverBaseUrl, state.mockMode).key === backend.key; } catch { return false; } };
export function DownloadSettingsPanel() {
  const p=usePreferenceCopy();
  const {t}=useTranslation();
  const store = useSettingsStore(); const preferences = store.experience.downloads;
  const deviceCopies = isTauri() || store.mockMode || canSaveBrowserChapters();
  const network = useConnectionInformation();
  const patch = (value: Partial<DownloadExperience>) => store.updateExperience((current) => ({ downloads: { ...current.downloads, ...value } }));
  return <div className="space-y-6">
    <section className="yomi-reader-preferences" aria-labelledby="download-data-title"><h2 id="download-data-title">{p.data}</h2>
      <label className="yomi-preference-toggle"><span><strong>{p.deviceOnly}</strong><small>{deviceCopies ? p.waitPage : t("browser_save_hint")}</small></span><input id="storage-unmetered-device" type="checkbox" aria-label={p.deviceOnly} disabled={!deviceCopies} checked={preferences.unmeteredOnly} onChange={(event) => patch({ unmeteredOnly: event.target.checked })} /></label>
      <label className="yomi-preference-toggle"><span><strong>{p.preloadOnly}</strong><small>{p.inView}</small></span><input type="checkbox" aria-label={p.preloadOnly} checked={preferences.preloadUnmeteredOnly} onChange={(event) => patch({ preloadUnmeteredOnly: event.target.checked })} /></label>
      <label className="yomi-preference-toggle"><span><strong>{p.tall}</strong><small>{p.tallHint}</small></span><input id="storage-tall-images" type="checkbox" aria-label={p.tall} disabled={!deviceCopies} checked={preferences.splitTallImages} onChange={(event) => patch({ splitTallImages: event.target.checked })} /></label>
      <div className="yomi-preference-grid"><label className="yomi-preference-choice">{p.cost}<ThemedSelect aria-label={p.cost} value={preferences.connectionCost} onValueChange={(value) => patch({ connectionCost: value as DownloadExperience["connectionCost"] })}><option value="automatic">{p.detect}</option><option value="metered">{p.metered}</option><option value="unmetered">{p.unmetered}</option></ThemedSelect></label><label className="yomi-preference-choice">{p.preload}<ThemedSelect id="storage-preload-pages" aria-label={p.preload} value={preferences.preloadPages} onValueChange={(value) => patch({ preloadPages: Number(value) })}>{Array.from({ length: 11 }, (_, index) => index).map((count) => <option key={count} value={count}>{count === 0 ? t("transition_none") : count}</option>)}</ThemedSelect></label></div>
      <p className="!mb-0 text-xs" role="status">{preferences.connectionCost === "automatic" && !network.connection?.type ? (preferences.unmeteredOnly || preferences.preloadUnmeteredOnly ? p.unknown : p.costUnknown) : isUnmetered(preferences,network.connection) ? p.unlimited : p.limited}</p>
      {deviceCopies && <div className="yomi-preference-grid"><label className="yomi-preference-choice">{p.deviceCount}<ThemedSelect id="storage-parallel" aria-label={p.deviceCount} value={store.downloadConcurrency} onValueChange={(value) => store.setDownloadConcurrency(Number(value))}>{[1, 2, 3, 4].map((count) => <option key={count} value={count}>{count}</option>)}</ThemedSelect></label><label className="yomi-preference-choice">{p.pageCount}<ThemedSelect aria-label={p.pageCount} value={preferences.pageConcurrency} onValueChange={(value) => patch({ pageConcurrency: Number(value) })}>{[1, 2, 3, 4, 5, 6].map((count) => <option key={count} value={count}>{count}</option>)}</ThemedSelect></label></div>}
      <div className="yomi-preference-grid"><label className="yomi-preference-choice">{p.aheadReading}<ThemedSelect id="storage-ahead" aria-label={p.aheadReading} value={store.autoDownloadCount} onValueChange={(value) => store.setAutoDownloadCount(Number(value))}>{[0, 1, 3, 5, 10].map((count) => <option key={count} value={count}>{count === 0 ? p.disabled : count===1 ? t("keys_next") : interpolate(p.next,{n:count})}</option>)}</ThemedSelect></label><p className="self-center text-xs leading-relaxed text-slate-400">{p.aheadHint}</p></div>
    </section>
    <CleanupSettingsPanel />
    <LibraryDownloadSettings />
  </div>;
}
function LibraryDownloadSettings() {
  const p=usePreferenceCopy();
  const {t}=useTranslation();
  const { serverBaseUrl, mockMode } = useSettingsStore();
  const backend = useMemo(() => progressBackend(serverBaseUrl, mockMode), [serverBaseUrl, mockMode]);
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const client = useQueryClient(); const [message, setMessage] = useState<"saved"|"failed">();
  useEffect(() => setMessage(undefined), [backend.key]);
  const query = useQuery({ queryKey: ["library-download-preferences", backend.key], queryFn: ({ signal }) => sdk.GetServerDownloadPreferences(undefined, undefined, signal), retry: false });
  const mutation = useMutation({ mutationFn: async ({ backend, patch }: { backend: ProgressBackend; patch: LibraryDownloadPatch }) => {
    const captured = createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live");
    const result = (await captured.SetServerDownloadPreferences({ input: { settings: patch } })).setSettings.settings;
    if (Object.entries(patch).some(([key, value]) => result[key as keyof typeof result] !== value)) throw new Error("The library did not confirm the change.");
    return result;
  }, onSuccess: (settings, { backend }) => { client.setQueryData(["library-download-preferences", backend.key], { settings }); if (stillSelected(backend)) setMessage("saved"); }, onError: (_error, { backend }) => { if (stillSelected(backend)) setMessage("failed"); } });
  const change = (patch: LibraryDownloadPatch) => { setMessage(undefined); mutation.mutate({ backend, patch }); };
  const savedSettings = query.data?.settings;
  const settings = savedSettings && mutation.isPending && mutation.variables?.backend.key === backend.key ? { ...savedSettings, ...mutation.variables.patch } : savedSettings;
  return <section className="yomi-reader-preferences" aria-labelledby="library-download-preferences-title"><h2 id="library-download-preferences-title">{p.library}</h2><p>{p.libraryHint}</p>{query.isPending ? <p role="status">{p.loading}</p> : query.isError || !settings ? <div className="space-y-3"><p>{p.unavailable}</p><button className="yomi-button yomi-button-secondary" onClick={() => void query.refetch()}>{p.retry}</button><SettingsLink className="yomi-text-link ml-3 text-sm" to="/settings/connection">{t("connection_settings")}</SettingsLink></div> : <>
      {typeof settings.downloadAsCbz === "boolean" && <label className="yomi-preference-toggle"><span><strong>{p.cbz}</strong><small>{p.newOnly}</small></span><input type="checkbox" aria-label={p.cbz} disabled={mutation.isPending} checked={settings.downloadAsCbz} onChange={(event) => change({ downloadAsCbz: event.target.checked })} /></label>}
      {typeof settings.maxSourcesInParallel === "number" && <div className="yomi-preference-grid"><label className="yomi-preference-choice">{p.sources}<ThemedSelect aria-label={p.sources} disabled={mutation.isPending} value={settings.maxSourcesInParallel} onValueChange={(value) => change({ maxSourcesInParallel: Number(value) })}>{Array.from({ length: 20 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}</option>)}</ThemedSelect></label></div>}
      {typeof settings.autoDownloadNewChapters === "boolean" && <label className="yomi-preference-toggle"><span><strong>{p.automatic}</strong><small>{p.newHint}</small></span><input type="checkbox" aria-label={p.automatic} disabled={mutation.isPending} checked={settings.autoDownloadNewChapters} onChange={(event) => change(event.target.checked ? { autoDownloadNewChapters: true, autoDownloadNewChaptersLimit: (settings.autoDownloadNewChaptersLimit ?? 0) > 0 ? settings.autoDownloadNewChaptersLimit : 5 } : { autoDownloadNewChapters: false })} /></label>}
      {settings.autoDownloadNewChapters && <><div className="yomi-preference-grid"><label className="yomi-preference-choice">{p.newLimit}<ThemedSelect aria-label={p.newLimit} disabled={mutation.isPending} value={settings.autoDownloadNewChaptersLimit ?? 0} onValueChange={(value) => change({ autoDownloadNewChaptersLimit: Number(value) })}><option value={0} disabled>{p.choose}</option>{[...new Set([1, 3, 5, 10, 20, 50, 100, settings.autoDownloadNewChaptersLimit ?? 0])].filter((count) => count > 0).sort((a, b) => a - b).map((count) => <option key={count} value={count}>{count}</option>)}</ThemedSelect></label></div>{typeof settings.excludeEntryWithUnreadChapters === "boolean" && <label className="yomi-preference-toggle"><span><strong>{p.backlog}</strong></span><input type="checkbox" aria-label={p.backlog} disabled={mutation.isPending} checked={settings.excludeEntryWithUnreadChapters} onChange={(event) => change({ excludeEntryWithUnreadChapters: event.target.checked })} /></label>}{typeof settings.autoDownloadIgnoreReUploads === "boolean" && <label className="yomi-preference-toggle"><span><strong>{p.reupload}</strong></span><input type="checkbox" aria-label={p.reupload} disabled={mutation.isPending} checked={settings.autoDownloadIgnoreReUploads} onChange={(event) => change({ autoDownloadIgnoreReUploads: event.target.checked })} /></label>}</>}
      {(mutation.isPending || message) && <p className="!mb-0 text-xs" role="status">{mutation.isPending ? p.saving : message && p[message]}</p>}
    </>}</section>;
}

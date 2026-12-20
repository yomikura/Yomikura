import {usePreferenceCopy,interpolate} from "../../locales/preferences/usePreferenceCopy";
import {useTranslation} from "../../hooks/useTranslation";
import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { createGraphqlClient } from "../../api/graphql/client";
import { cancelCleanupJobs, getCleanupJobs } from "../../api/suwayomi/cleanupStorage";
import { runDownloadCleanup } from "../../api/suwayomi/downloadCleanup";
import { ThemedSelect } from "../ui/ThemedSelect";
export function CleanupSettingsPanel() {
  const p=usePreferenceCopy();
  const {language}=useTranslation();
  const store = useSettingsStore(), preferences = store.experience.downloads;
  const backend = useMemo(() => progressBackend(store.serverBaseUrl, store.mockMode), [store.serverBaseUrl, store.mockMode]);
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const categories = useQuery({ queryKey: ["categories", store.serverBaseUrl, store.mockMode], queryFn: () => sdk.GetCategories(), retry: false });
  const jobs = useQuery({ queryKey: ["download-cleanup", backend.key], queryFn: () => getCleanupJobs(backend), retry: false });
  const excluded = preferences.excludedCategories[backend.key] ?? [];
  const collections = categories.data?.categories.nodes ?? [];
  const choices = collections.some((category) => category.id === 0) ? collections : [{ id: 0, name: p.uncategorized }, ...collections];
  const patch = (value: Partial<typeof preferences>) => store.updateExperience((current) => ({ downloads: { ...current.downloads, ...value } }));
  useEffect(() => { void runDownloadCleanup(backend).catch(() => undefined); }, [backend, preferences, store.autoDeleteReadChapters]);
  return <section className="yomi-reader-preferences" aria-labelledby="download-cleanup-title"><h2 id="download-cleanup-title">{p.cleanup}</h2><p>{p.cleanupHint}</p>
    <label className="yomi-preference-choice">{p.target}
      <ThemedSelect aria-label={p.target} value={preferences.cleanupTarget??"both"}
        onValueChange={value=>patch({cleanupTarget:value as "device"|"server"|"both"})}>
        <option value="device">{p.device}</option><option value="server">{p.server}</option><option value="both">{p.locations}</option>
      </ThemedSelect>
    </label>
    <p>{p.targetHint}</p>
    <label className="yomi-preference-toggle"><span><strong>{p.remove}</strong></span><input aria-label={p.remove} type="checkbox" checked={store.autoDeleteReadChapters} onChange={(event) => store.setAutoDeleteReadChapters(event.target.checked)} /></label>
    <label className="yomi-preference-toggle"><span><strong>{p.marked}</strong></span><input aria-label={p.marked} type="checkbox" checked={preferences.removeAfterMarkedRead} onChange={(event) => { patch({ removeAfterMarkedRead: event.target.checked }); if (!event.target.checked) void cancelCleanupJobs("manual").catch(() => undefined); }} /></label>
    <label className="yomi-preference-toggle"><span><strong>{p.protect}</strong></span><input aria-label={p.protect} type="checkbox" checked={preferences.keepBookmarked} onChange={(event) => patch({ keepBookmarked: event.target.checked })} /></label>
    <div className="yomi-preference-grid"><label className="yomi-preference-choice">{p.recent}<ThemedSelect aria-label={p.recent} value={preferences.keepRecentChapters} onValueChange={(value) => patch({ keepRecentChapters: Number(value) })}>{Array.from({ length: 21 }, (_, index) => <option key={index} value={index}>{index === 0 ? p.removeOne : interpolate(p.keep,{n:index})}</option>)}</ThemedSelect></label><label className="yomi-preference-choice">{p.delay}<ThemedSelect aria-label={p.delay} value={preferences.cleanupDelayHours} onValueChange={(value) => patch({ cleanupDelayHours: Number(value) })}>{[...new Set([0, 1, 24, 72, 168, preferences.cleanupDelayHours])].sort((a, b) => a - b).map((hours) => <option key={hours} value={hours}>{hours === 0 ? p.none : new Intl.NumberFormat(language,{style:"unit",unit:"hour",unitDisplay:"long"}).format(hours)}</option>)}</ThemedSelect></label></div>
    <fieldset className="mt-4 border-t border-white/10 pt-4"><legend className="pr-3 text-sm text-slate-300">{p.collections}</legend>{categories.isPending ? <p role="status">{p.loading}</p> : categories.isError ? <p className="text-xs text-slate-400">{p.collectionsError}</p> : <div className="mt-3 flex flex-wrap gap-4">{choices.map((category) => <label key={category.id} className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={excluded.includes(category.id)} onChange={(event) => { const ids = event.target.checked ? [...excluded, category.id] : excluded.filter((id) => id !== category.id); store.updateExperience((current) => ({ downloads: { ...current.downloads, excludedCategories: { ...current.downloads.excludedCategories, [backend.key]: ids } } })); }} /><bdi>{category.name}</bdi></label>)}</div>}</fieldset>
    <p className="!mb-0 mt-4 text-xs" role="status">{jobs.isPending?p.check:jobs.isError?p.cleanupError:interpolate(p.waiting,{n:jobs.data.length.toLocaleString(language)})}</p>
  </section>;
}

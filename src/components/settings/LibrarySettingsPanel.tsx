import { useTranslation } from "../../hooks/useTranslation";
import { usePreferenceCopy } from "../../locales/preferences/usePreferenceCopy";
import { usePolicyCopy } from "../../locales/policy/usePolicyCopy";
import { RememberShelf } from "../../features/library/RememberShelf";
import { Waiting } from "../../components/ui/Waiting";
import { SettingsLink } from "../SettingsLink";
import { lazy, Suspense, useMemo, useLayoutEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { createGraphqlClient } from "../../api/graphql/client";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { IncludeOrExclude } from "../../api/graphql/generated/graphql";
import type { GetLibraryPolicyQuery, PartialSettingsTypeInput, UpdateCategoryPatchInput } from "../../api/graphql/generated/graphql";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { ThemedSelect } from "../ui/ThemedSelect";
import { LibraryUpdateButton } from "../library/LibraryUpdateButton";
type PolicyPatch = Pick<PartialSettingsTypeInput, "globalUpdateInterval" | "excludeUnreadChapters" | "excludeNotStarted" | "excludeCompleted" | "updateMangas">;
type Collection = GetLibraryPolicyQuery["categories"]["nodes"][number];
const NotificationSettings = lazy(() => import("../../notifications/NotificationSettings"));
const ChapterNoticeSettings = lazy(() => import("./ChapterNoticeSettings"));
export default function LibrarySettingsPanel() {
  const { t } = useTranslation();
  const { copy } = usePolicyCopy();
  const backend = useProgressBackend();
  return backend ? <LibraryPolicyEditor key={JSON.stringify([backend.key, backend.libraryId])} backend={backend} /> : <p className="text-sm text-slate-400">{copy.connect} <SettingsLink to="/settings/connection">{t("connection_settings")}</SettingsLink></p>;
}
function LibraryPolicyEditor({ backend }: { backend: ProgressBackend }) {
  const labels = usePreferenceCopy();
  const { copy, message } = usePolicyCopy();
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const client = useQueryClient(), store = useSettingsStore();
  const policyKey = ["library-policy", backend.key, backend.libraryId];
  const query = useQuery({ queryKey: policyKey, queryFn: ({ signal }) => sdk.GetLibraryPolicy(undefined, undefined, signal), retry: false });
  const policy = useMutation({ mutationFn: async (patch: PolicyPatch) => {
    if (!isSelectedLibrary(backend)) throw new Error("Library changed");
    const settings = (await sdk.SetLibraryPolicy({ input: { settings: patch } }, undefined, AbortSignal.timeout(15000))).setSettings.settings;
    if (Object.entries(patch).some(([key, value]) => settings[key as keyof typeof settings] !== value)) throw new Error("Unconfirmed policy");
    return settings;
  }, onSuccess: (settings) => {
    client.setQueryData<GetLibraryPolicyQuery>(policyKey, (previous) => previous ? { ...previous, settings } : previous);
    void client.invalidateQueries({ queryKey: ["server-settings"] });
  } });
  const collection = useMutation({ mutationFn: async ({ id, patch }: { id: number; patch: UpdateCategoryPatchInput }) => {
    if (!isSelectedLibrary(backend)) throw new Error("Library changed");
    const saved = (await sdk.SetCollectionPolicy({ input: { id, patch } }, undefined, AbortSignal.timeout(15000))).updateCategory?.category;
    if (!saved || saved.id !== id || Object.entries(patch).some(([key, value]) => saved[key as keyof Collection] !== value)) throw new Error("Unconfirmed collection");
    return saved;
  }, onSuccess: (saved) => {
    client.setQueryData<GetLibraryPolicyQuery>(policyKey, (previous) => previous ? { ...previous, categories: { ...previous.categories, nodes: previous.categories.nodes.map((item) => item.id === saved.id ? saved : item) } } : previous);
    void client.invalidateQueries({ queryKey: ["categories"] });
  } });
  const settings = query.data?.settings;
  const choices = [
    [IncludeOrExclude.Unset, copy.defaults],
    [IncludeOrExclude.Include, copy.include],
    [IncludeOrExclude.Exclude, copy.exclude],
  ] as const;
  const earlierInterval = !backend.isDemo ? store.libraryUpdateIntervalHours : 0;
  const retry = useRef<HTMLButtonElement>(null);
  const restoring = useRef(false);
  useLayoutEffect(() => {
    if (!restoring.current || query.isFetching) return;
    restoring.current = false;
    if (document.activeElement !== document.body) return;
    (retry.current ?? document.getElementById("library-automatic-checks"))?.focus();
  }, [query.isFetching]);
  const feedback = (pending: boolean, error: boolean, success: boolean, saved: string) => {
    if (!pending && !error && !success) return null;
    return <p className="!mb-0 mt-4 text-sm" role="status" aria-atomic="true">
      {pending ? copy.saving : error ? copy.failed : saved}
    </p>;
  };
  return <div className="space-y-6">
    <section className="yomi-reader-preferences" aria-labelledby="library-policy-title">
      <h2 id="library-policy-title">{copy.title}</h2>
      <p>{copy.intro}</p>
      <LibraryUpdateButton showLastCheck />
      {query.isPending && !query.errorUpdateCount ? <p role="status">{copy.loading}</p> : query.isError || !settings ? (
        <div>
          <p role="status">{query.isFetching ? copy.loading : copy.loadError}</p>
          <button ref={retry} type="button" className="yomi-button yomi-button-secondary"
            aria-disabled={query.isFetching} onBlur={event => {
              if (event.relatedTarget) restoring.current = false;
            }} onClick={() => {
              if (query.isFetching) return;
              restoring.current = document.activeElement === retry.current;
              void query.refetch();
            }}>{copy.retry}</button>
        </div>
      ) : <>
        <label className="yomi-preference-choice mt-5">{labels.policyInterval}
          <ThemedSelect id="library-automatic-checks" aria-label={labels.policyInterval}
            disabled={policy.isPending} value={settings.globalUpdateInterval}
            onValueChange={value => policy.mutate({ globalUpdateInterval: Number(value) })}>
            {[...new Set([0, 6, 12, 24, 48, settings.globalUpdateInterval, earlierInterval])]
              .sort((a, b) => a - b).map(hours =>
                <option key={hours} value={hours}>{hours === 0 ? copy.off : message("interval", { hours })}</option>)}
          </ThemedSelect>
        </label>
        <p className="!mt-2 text-xs">{copy.running}</p>
        {earlierInterval > 0 && <div className="mb-4 text-sm">
          <p>{message("legacy", { hours: earlierInterval })}</p>
          <button type="button" className="yomi-text-link mt-2" onClick={store.dismissLegacyLibrarySchedule}>{copy.dismiss}</button>
        </div>}
        {([
          ["excludeUnreadChapters", copy.unread, copy.unreadHint],
          ["excludeNotStarted", copy.notStarted, copy.activity],
          ["excludeCompleted", copy.completed, copy.completedHint],
          ["updateMangas", copy.metadata, copy.metadataHint],
        ] as const).map(([key, label, detail]) =>
          <label key={key} className="yomi-preference-toggle">
            <span><strong>{label}</strong><small id={"policy-" + key}>{detail}</small></span>
            <input aria-label={label} aria-describedby={"policy-" + key} disabled={policy.isPending}
              type="checkbox" checked={settings[key]} onChange={event => policy.mutate({ [key]: event.target.checked })} />
          </label>)}
        {feedback(policy.isPending, policy.isError, policy.isSuccess, copy.saved)}
      </>}
      <label className="yomi-preference-toggle">
        <span><strong>{labels.duplicateEditions}</strong><small id="duplicates-hint">{copy.duplicatesHint}</small></span>
        <input type="checkbox" id="library-duplicates" aria-label={labels.duplicateEditions} aria-describedby="duplicates-hint"
          checked={store.experience.duplicateReadLibraries[backend.key] === true}
          onChange={event => store.updateExperience(current => ({
            duplicateReadLibraries: { ...current.duplicateReadLibraries, [backend.key]: event.target.checked },
          }))} />
      </label>
    </section>
    <RememberShelf />
    <Suspense fallback={<Waiting message="wait_settings"/>}><NotificationSettings /></Suspense>
    {!backend.isDemo && <Suspense fallback={<Waiting message="wait_settings"/>}><ChapterNoticeSettings /></Suspense>}
    {query.data && <section className="yomi-reader-preferences" aria-labelledby="collection-rules-title">
      <h2 id="collection-rules-title" tabIndex={-1}>{labels.collectionRules}</h2>
      <p>{copy.rulesHint}</p>
      <div className="space-y-5">
        {query.data.categories.nodes.map(item =>
          <fieldset key={item.id} className="min-w-0 rounded-xl border border-white/10 p-4">
            <legend className="max-w-full break-words px-2 text-sm font-semibold text-slate-200">
              <bdi>{item.name}</bdi>
            </legend>
            {item.id === 0 ? <p className="text-sm text-slate-400">{copy.uncategorized}</p> : <>
              <label className="mb-4 flex items-center gap-3 text-sm text-slate-300">
                <input type="checkbox" aria-label={message("newNamed", { name: item.name })}
                  disabled={collection.isPending} checked={item.default}
                  onChange={event => collection.mutate({ id: item.id, patch: { default: event.target.checked } })} />
                {copy.newBooks}
              </label>
              <div className="yomi-preference-grid">
                {([["includeInUpdate", copy.updates], ["includeInDownload", copy.downloads]] as const).map(([key, title]) =>
                  <label key={key} className="yomi-preference-choice">{title}
                    <ThemedSelect aria-label={message("named", { action: title, name: item.name })}
                      disabled={collection.isPending} value={item[key]}
                      onValueChange={value => collection.mutate({ id: item.id, patch: { [key]: value as IncludeOrExclude } })}>
                      {choices.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                    </ThemedSelect>
                  </label>)}
              </div>
              {collection.variables?.id === item.id &&
                feedback(collection.isPending, collection.isError, collection.isSuccess, copy.collectionSaved)}
            </>}
          </fieldset>)}
      </div>
    </section>}
  </div>;
}

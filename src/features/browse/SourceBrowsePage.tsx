import { DiscoverCopy, languageLabel, useDiscoverCopy } from "../../locales/discover/DiscoverCopy";
import { useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { Waiting } from "../../components/ui/Waiting";
import { directoryKey, sourceScope, sourceVisible } from "./sourcePolicy";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { useQuickDraft } from "../../app/quickDraft";
import { SettingsLink } from "../../components/SettingsLink";
import { PullRefresh } from "../../components/library/RefreshActions";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Pin, Search, SlidersHorizontal } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import { FetchSourceMangaType } from "../../api/graphql/generated/graphql";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { classifySourceProblem } from "../../api/suwayomi/errors";
import { SourceRecoveryPanel } from "../../components/source/SourceRecoveryPanel";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { activeCatalogFilterCount, buildCatalogFilterModel, CatalogFilterError, catalogFilterChanges, normalizeCatalogFilters, restoreCatalogFilters, serializeCatalogFilters, type FilterValues } from "./catalogFilters";
import { CatalogFilterForm, filterMessage } from "./CatalogFilterForm";
import { buildSourceBrowsePath, readSourceBrowseQuery } from "./sourceBrowseRoute";
import { fetchAllSources } from "../../api/library/fetchAllSources";
import { savedSearchLibraryKey, verifySavedSearchLibrary } from "./savedSourceSearch";
import { MangaCard, SearchSourcePreferences, catalogMembership } from "./SearchResultActions";
import { useTranslation } from "../../hooks/useTranslation";

const CatalogReview = lazy(() => import("./CatalogReview"));

export default function SourceBrowsePage() {
  return <DiscoverCopy><SourceBrowsePageContent /></DiscoverCopy>;
}

function SourceBrowsePageContent() {
  const backend = useProgressBackend();
  const auth=useDesktopAuthRevision();
  const profile = useSettingsStore(state => state.activeProfileId);
  const { t } = useTranslation();
  if (!backend) return <SettingsLink to="/settings/connection">{t("connection_settings")}</SettingsLink>;
  return <SourceCatalog key={sourceScope(backend, profile)+":"+auth} backend={backend} auth={auth} />;
}

function SourceCatalog({ backend, auth }: { backend: ProgressBackend; auth:number }) {
  const { t, language } = useTranslation();
  const copy = useDiscoverCopy();
  const { sourceId = "" } = useParams<{ sourceId: string }>();
  const [params, setParams] = useSearchParams(); const navigate = useNavigate();
  const query = readSourceBrowseQuery(params); const rawFilters = params.get("filters");
  const { savedSearches, addSavedSearch, experience, updateExperience, recordSourceVisit, activeProfileId, showNsfw, connectionStatus } = useSettingsStore();
  const secondary = "yomi-button yomi-button-secondary";
  const connected = backend.isDemo || connectionStatus === "connected";
  const libraryKey = savedSearchLibraryKey(backend);
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const { notify, requestText } = useFeedback();
  const [input, setInput] = useState(query);
  const listing = params.get("listing") === "latest" ? "latest" : "popular";
  const setListing = (value: "popular" | "latest") => {
    const next = new URLSearchParams(params);
    if (value === "latest") next.set("listing", value); else next.delete("listing");
    next.delete("page");
    setParams(next);
  };
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const [editor, setEditor] = useState<{ signature: string; values: FilterValues }>();
  const closeFilters = () => {
    setEditor(undefined);
    filterTrigger.current?.focus();
  };
  const client = useQueryClient();
  useEffect(() => { setInput(query); }, [query, sourceId]);
  useQuickDraft(setInput);
  useEffect(() => { setEditor(undefined); }, [sourceId, rawFilters]);
  const sources = useQuery({ queryKey: ["sources", backend.key, backend.libraryId], queryFn: ({ signal }) => fetchAllSources(sdk, signal), enabled: !!sourceId });
  const metadataKey = ["source-filters", backend.key, sourceId, backend.libraryId,activeProfileId,auth];
  const metadata = useQuery({ queryKey: metadataKey, queryFn: async () => {
    const data = await sdk.GetSourceFilters({ id: sourceId });
    if (String(data.source.id) !== sourceId) throw new CatalogFilterError("The filter definitions belong to another source. Reload this source before applying filters.", "foreignFilter");
    return data;
  }, enabled: !!sourceId, retry: false, refetchOnWindowFocus: false });
  const source = sources.data?.sources.nodes.find((item) => String(item.id) === sourceId);
  const directory = directoryKey(backend, activeProfileId);
  const alternatives = sources.data?.sources.nodes.filter(s => s.extension?.isInstalled !== false &&
    String(s.id) !== sourceId && sourceVisible(s, experience.sourceVisibility[directory] ?? []) &&
    (!experience.applyContentFilterToInstalled || showNsfw || !s.isNsfw)) ?? [];
  useEffect(() => {
    if (source && !experience.incognito) recordSourceVisit(directory, sourceId);
  }, [directory, sourceId, source?.id, recordSourceVisit, experience.incognito]);
  const sourceName = source?.name ?? metadata.data?.source.name ?? t("discover");
  const model = useMemo(() => metadata.data && String(metadata.data.source.id) === sourceId ? buildCatalogFilterModel(sourceId, normalizeCatalogFilters(metadata.data.source.filters), metadata.data.aboutServer?.version) : undefined, [metadata.data, sourceId]);
  const hasEnvelope = !!rawFilters && rawFilters !== "{}";
  const restored = useMemo(() => {
    if (!hasEnvelope) return { values: model?.defaults, error: "", serialized: "{}" };
    if (!model) return { values: undefined, error: metadata.isError ? copy.offlineFilter : "", serialized: rawFilters! };
    try {
      if (!model.controls.length) return { values:undefined, error:copy.noFilters, serialized:rawFilters! };
      const values = restoreCatalogFilters(model, rawFilters);
      return { values, error: "", serialized: serializeCatalogFilters(model, values) };
    } catch (error) { return { values: undefined, error: filterMessage(error, copy), serialized: rawFilters! }; }
  }, [hasEnvelope, rawFilters, model, metadata.isError, copy]);
  const activeCount = model && restored.values ? activeCatalogFilterCount(model, restored.values) : 0;
  const type = query.trim() || hasEnvelope ? FetchSourceMangaType.Search : listing === "latest" && source?.supportsLatest ? FetchSourceMangaType.Latest : FetchSourceMangaType.Popular;
  const scope = JSON.stringify([backend.key, backend.libraryId, sourceId, query, rawFilters, type, activeProfileId, auth]);
  const requestedPage = Number(params.get("page"));
  const page = Number.isInteger(requestedPage) && requestedPage > 0 && requestedPage <= 2147483647 ? requestedPage : 1;
  const ready = connected && !!sourceId && (listing !== "latest" || sources.isSuccess) && (!hasEnvelope || !!model && !!restored.values && !restored.error);
  const catalogKey = ["source-browse", scope, page] as const;
  const catalog = useQuery({
    queryKey: catalogKey, enabled: ready, retry: false,
    queryFn: async ({ signal }) => {
      const requestSdk = createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { signal, libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live");
      let filters;
      if (hasEnvelope) {
        const checked = await requestSdk.GetSourceFilters({ id: sourceId });
        if (String(checked.source.id) !== sourceId) throw new CatalogFilterError("The filter definitions belong to another source. Reload this source before applying filters.", "foreignFilter");
        client.setQueryData(metadataKey, checked);
        const current = buildCatalogFilterModel(sourceId, normalizeCatalogFilters(checked.source.filters), checked.aboutServer?.version);
        filters = catalogFilterChanges(current, restoreCatalogFilters(current, rawFilters));
      }
      return requestSdk.FetchSourceManga({ input: { source: sourceId, page, type, query: type === FetchSourceMangaType.Search ? query.trim() : undefined,
        ...(filters ? { filters } : {}),
      } });
    },
  });
  const openFilters = () => {
    if (model) setEditor({ signature: model.signature, values: { ...(restored.values ?? model.defaults) } }); else void metadata.refetch();
  };
  const apply = (serialized: string) => { closeFilters(); if (page === 1 && input === query && serialized === rawFilters && ready) void catalog.refetch(); navigate(buildSourceBrowsePath(sourceId, input, serialized)); };
  const clear = () => { setEditor(undefined); navigate(buildSourceBrowsePath(sourceId, query)); };
  const isPinned = !!libraryKey && savedSearches.some((saved) => saved.libraryKey === libraryKey &&
    saved.sourceId === sourceId && saved.query === query && (saved.filters || "{}") === restored.serialized);
  const pin = async () => {
    const name = await requestText({ title: copy.saveTitle, detail: copy.saveHint, initialValue: `${sourceName} — ${query || copy.filtered}`, confirmLabel: copy.save });
    if (!name?.trim()) return;
    try {
      const owner = await verifySavedSearchLibrary(backend);
      addSavedSearch({ name, sourceId, query, filters: restored.serialized, libraryKey: owner });
      notify(copy.saved, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : copy.verify, "error");
    }
  };
  const payload = catalog.data?.fetchSourceManga;
  const filterError = restored.error || (catalog.error instanceof CatalogFilterError ? filterMessage(catalog.error,copy) : "");
  const mangas = (payload?.mangas ?? []).filter((manga) => !experience.hideLibraryEntries || !manga.inLibrary);
  const onlyLibraryMatches = experience.hideLibraryEntries && !!payload?.mangas.length && !mangas.length;
  const problem = catalog.isError ? classifySourceProblem(catalog.error) : null;
  const savedFromResults = catalogMembership(client, catalogKey);
  const eligible = [...new Map(mangas.filter(m => m.inLibrary === false && m.url?.trim()).map(m => [m.id, { id: m.id, title: m.title, sourceId, url:m.url }])).values()];
  const view = JSON.stringify([scope, page, experience.hideLibraryEntries]);

  const [review, setReview] = useState<{ view: string; defaults: boolean; books: typeof eligible; done?: boolean; stale?:boolean }>();
  const valid = review?.view === view && (review.done || (review.defaults && connected) ||
    (!review.defaults && ready && !catalog.isError && !filterError && JSON.stringify(review.books) === JSON.stringify(eligible)));
  useEffect(() => {
    if (review && !valid) {
      setReview(undefined);
      notify(copy.changed, "info");
    }
  }, [valid, review, notify]);
  const changePage = (pageNumber: number) => {
    const next = new URLSearchParams(params);
    if (pageNumber > 1) next.set("page", String(pageNumber)); else next.delete("page");
    setParams(next);
  };
  const sourceActions = <>
          {!!alternatives.length && <ThemedSelect aria-label={copy.switchSource} className="yomi-field max-w-48" value={sourceId}
            onValueChange={id => { if (id !== sourceId) navigate("/browse/" + encodeURIComponent(id)); }}>
            <option value={sourceId}>{copy.switchSource}</option>
            {alternatives.map(s => <option key={String(s.id)} value={String(s.id)}>{s.name} · {languageLabel(copy, s.lang)}</option>)}
          </ThemedSelect>}
          {source?.lang === "localsourcelang" && <SettingsLink className={secondary} to="/settings/advanced">{t("import_options")}</SettingsLink>}
          <PullRefresh label={copy.reload} button scope={scope + page}
            blocked={!ready || catalog.isFetching || editor ? copy.blocked : undefined}
            action={async () => { await catalog.refetch({ throwOnError: true }); notify(copy.refreshed, "success"); }} />
  </>;
  const listings = source?.supportsLatest && !query.trim() && !hasEnvelope && (
    <div role="group" aria-label={copy.order} className="yomi-toolbar-segment min-w-40">
      {(["popular", "latest"] as const).map(item => (
        <button type="button" key={item} onClick={() => setListing(item)} aria-pressed={listing === item}>
          {item === "popular" ? copy.popular : copy.latest}
        </button>
      ))}
    </div>
  );
  return <div className="room-catalog min-h-screen bg-transparent pb-24">
    <div className="z-20 mb-6 border-b border-white/5 bg-ink-950/40 px-4 py-4 backdrop-blur-xl sm:px-6 lg:sticky lg:top-0">
      <div className="mx-auto flex max-w-7xl flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2"><div className="flex min-w-0 items-center gap-3"><Link to="/browse" aria-label={copy.back} className="yomi-utility-button"><ArrowLeft className="h-5 w-5 rtl:rotate-180" /></Link><h1 dir="auto" className="yomi-workspace-title truncate">{sourceName}</h1></div>
          {sourceActions}
          {(query.trim() || hasEnvelope) && (libraryKey
            ? <button type="button" disabled={isPinned || !ready} onClick={() => void pin()} className="yomi-button yomi-button-secondary shrink-0"><Pin />{isPinned ? copy.pinned : copy.pinSearch}</button>
            : <SettingsLink to="/settings/connection" className="yomi-text-link shrink-0 text-sm">{copy.connect}</SettingsLink>)}
        </div>
        <form className="flex gap-2" onSubmit={(event) => {
          event.preventDefault();
          const nextFilters = hasEnvelope ? restored.serialized : undefined;
          if (page === 1 && input === query && nextFilters === (rawFilters ?? undefined) && ready) void catalog.refetch();
          navigate(buildSourceBrowsePath(sourceId, input, nextFilters));
        }}><label className="catalog-query relative min-w-0 flex-1"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" /><input dir="auto" aria-label={copy.sourceSearch} placeholder={copy.sourceSearch + "…"} className="yomi-field" value={input} onChange={(event) => setInput(event.target.value)} /></label><button type="submit" className={secondary}>{t("search")}</button></form>
        <div className="flex flex-wrap items-center gap-2">
          {listings}
          {libraryKey && connected && <button className={secondary}
            onClick={() => setReview({view, defaults:true, books:[]})}>{copy.defaults}</button>}
          {libraryKey && ready && !catalog.isError && eligible.length > 0 && <button className={secondary}
            disabled={catalog.isFetching} onClick={() => setReview({view, defaults:false, books:eligible})}>{copy.add}</button>}
          {source?.isConfigurable && <SearchSourcePreferences source={source} />}
          <button type="button" ref={filterTrigger} disabled={metadata.isLoading || !!model && !model.nodes.length} aria-expanded={!!editor} onClick={() => editor ? setEditor(undefined) : openFilters()} className={secondary}><SlidersHorizontal />{metadata.isError ? copy.retryFilters : hasEnvelope ? copy.applied + (activeCount ? " (" + activeCount.toLocaleString(language) + ")" : "") : t("filters")}</button>
          {hasEnvelope && <button type="button" onClick={clear} className="text-xs text-yomi-jade underline">{t("clear_filters")}</button>}
          {model && !model.nodes.length && <span className="text-xs text-slate-400">{copy.noFilters}</span>}
        </div>
        {editor && model && <>{editor.signature !== model.signature && <p role="status" className="text-xs text-amber-200">{copy.filterChange}</p>}<CatalogFilterForm key={`${sourceId}:${model.signature}`} model={model} initialValues={editor.signature === model.signature ? editor.values : model.defaults} onApply={apply} onCancel={closeFilters} /></>}
      </div>
    </div>
    {review && valid && <Suspense fallback={<p role="status">{copy.opening}</p>}>
      <CatalogReview catalogKey={catalogKey} backend={backend} sourceId={sourceId} sourceName={sourceName} books={review.books}
        defaults={review.defaults} close={() => {
          setReview(undefined);
          if(review.stale) void catalog.refetch();
        }}
        saved={(ids,stale) => {
          setReview({...review, done:true,stale});
          ids.forEach(id => savedFromResults(id));
          if(stale){
            void client.invalidateQueries({queryKey:["source-browse"],refetchType:"none"});
            void client.invalidateQueries({queryKey:["global-search-batch"],refetchType:"none"});
          }
        }} />
    </Suspense>}
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      {!connected ? connectionStatus === "error"
        ? <p role="alert" className="yomi-route-empty">{copy.reconnect} <SettingsLink to="/settings/connection">{t("connection_settings")}</SettingsLink></p>
        : <p role="status" className="yomi-route-empty">{copy.waiting}</p>
        : filterError ? <div role="alert" className="space-y-3 rounded-xl border border-amber-200/20 bg-ink-900 p-5"><h2 className="font-semibold text-slate-200">{copy.reviewTitle}</h2><p className="text-sm text-slate-400">{filterError}</p><div className="flex flex-wrap gap-3"><button type="button" onClick={openFilters} className={secondary}>{model ? copy.review : copy.retryFilters}</button><button type="button" onClick={clear} className={secondary}>{copy.reset}</button></div></div>
        : !ready && listing === "latest" && sources.isError
          ? <SourceRecoveryPanel problem={classifySourceProblem(sources.error)} sourceId={sourceId} sourceName={sourceName}
              onRetry={()=>void sources.refetch()} retryLabel={t("retry")} />
        : !ready || catalog.isPending ? <Waiting message={ready ? "wait_catalog" : "loading_sources"} shape="shelf"/>
        : catalog.isError ? <SourceRecoveryPanel problem={problem} sourceId={sourceId} sourceName={sourceName} searchedTitle={query || null} onRetry={() => void catalog.refetch()} />
        : onlyLibraryMatches ? <div className="yomi-route-empty"><h2>{copy.inLibrary}</h2><p>{copy.nextHint}</p><button className={secondary} onClick={() => updateExperience({ hideLibraryEntries: false })}>{copy.showBooks}</button></div>
        : !mangas.length ? <SourceRecoveryPanel title={t("source_no_results")} detail={t("source_adjust_query")} sourceName={sourceName} searchedTitle={query || null} onRetry={() => void catalog.refetch()} />
        : <div className="space-y-8"><div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">{mangas.map((manga) => <MangaCard key={manga.id} manga={manga} serverBaseUrl={backend.serverBaseUrl} onSaved={savedFromResults} />)}</div>
        </div>}
      {ready && payload && !catalog.isError && <div className="mt-6 flex items-center justify-center gap-4 border-t border-white/5 pt-6">{page > 1 && <button type="button" onClick={() => changePage(page - 1)} className={secondary}>{copy.prev}</button>}{payload.hasNextPage && <button type="button" onClick={() => changePage(page + 1)} className="yomi-button yomi-button-primary">{copy.next}</button>}</div>}
    </div>
  </div>;
}

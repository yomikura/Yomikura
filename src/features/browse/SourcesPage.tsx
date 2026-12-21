import { DiscoverCopy, languageLabel, named, useDiscoverCopy } from "../../locales/discover/DiscoverCopy";
import {useBookListView} from "../../app/BookNavigation";
import { useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { Waiting } from "../../components/ui/Waiting";
import { directoryKey, sourceVisible } from "./sourcePolicy";
import { useQuickDraft } from "../../app/quickDraft";
import { SettingsLink } from "../../components/SettingsLink";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { FetchSourceMangaType } from "../../api/graphql/generated/graphql";
import { MangaCard, catalogMembership } from "./SearchResultActions";
import { LibraryCover } from "../../components/library/LibraryCover";
import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Globe, Settings, Pin, PinOff, X, Compass, Puzzle, RadioTower, Search, ArrowRight } from "lucide-react";
import { useSettingsStore, type SavedSearch } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { fetchAllSources } from "../../api/library/fetchAllSources";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { useTranslation } from "../../hooks/useTranslation";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { buildSourceBrowsePath } from "./sourceBrowseRoute";
import { groupReadingSources, type SourceSummary } from "./sourceGroups";
import { savedSearchLibraryKey, verifySavedSearchLibrary } from "./savedSourceSearch";

const SourceVisibility = lazy(() => import("./SourceVisibility"));

export default function SourcesPage() {
  return <DiscoverCopy><SourcesPageContent /></DiscoverCopy>;
}

function SourcesPageContent() {
  const backend = useProgressBackend();
  const profile = useSettingsStore(s => s.activeProfileId);
  const { t } = useTranslation();
  if (!backend) return <SettingsLink to="/settings/connection">{t("connection_settings")}</SettingsLink>;
  return <Sources key={JSON.stringify([backend.key, backend.libraryId, profile])} backend={backend} />;
}

function Sources({ backend }: { backend: ProgressBackend }) {
  const { t } = useTranslation();
  const copy = useDiscoverCopy();
  const { savedSearches, deleteSavedSearch, assignSavedSearch, experience, toggleSourcePin, updateExperience, activeProfileId, showNsfw } = useSettingsStore();
  const { notify } = useFeedback();
  const navigate = useNavigate();
  const [{quickTitle,scope,filter},setBrowse]=useBookListView({quickTitle:"",scope:"",filter:""});
  const setQuickTitle=(quickTitle:string)=>setBrowse({quickTitle});
  useQuickDraft(setQuickTitle);
  const [assigning, setAssigning] = useState(false);
  const libraryKey = savedSearchLibraryKey(backend);
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const sourcesQuery = useQuery({ queryKey: ["sources", backend.key, backend.libraryId], queryFn: ({ signal }) => fetchAllSources(sdk, signal) });
  const [organizing, setOrganizing] = useState(false);
  const key = directoryKey(backend, activeProfileId);
  const visibility = experience.sourceVisibility[key] ?? [];
  const installed = (sourcesQuery.data?.sources.nodes ?? []).filter((source) => source.extension?.isInstalled !== false && (!experience.applyContentFilterToInstalled || showNsfw || !source.isNsfw));
  const sources = installed.filter(source => sourceVisible(source, visibility));
  const sourceById = new Map(installed.map((source) => [String(source.id), source]));
  const currentSearches = libraryKey ? savedSearches.filter((search) => search.libraryKey === libraryKey) : [];
  const olderSearches = savedSearches.filter((search) => !search.libraryKey);
  const assign = async (id: string) => {
    setAssigning(true);
    try {
      assignSavedSearch(id, await verifySavedSearchLibrary(backend));
      notify(copy.assigned, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : copy.verify, "error");
    } finally {
      setAssigning(false);
    }
  };
  const [intro, emphasis, outro] = copy.hero.split("*");
  const savedRows = (items: SavedSearch[], older = false) => <div className="yomi-catalog">
    {items.map((search) => {
      const source = sourceById.get(search.sourceId);
      const row = <><Pin className="h-4 w-4 shrink-0 text-yomi-jade" aria-hidden="true" />
        <div className="yomi-catalog-copy"><strong dir="auto">{search.name}</strong>
          <small><bdi>{source ? source.name : copy.unavailable}</bdi> · {search.query ? <bdi>“{search.query}”</bdi> : copy.filtered}</small>
        </div></>;
      return <div key={search.id} className="yomi-catalog-item flex-wrap">
        {!older && source
          ? <Link to={buildSourceBrowsePath(search.sourceId, search.query, search.filters)} className="flex min-w-0 flex-1 items-center gap-3">{row}</Link>
          : <div className="flex min-w-0 flex-1 items-center gap-3">{row}</div>}
        {older && libraryKey && source && <button type="button" disabled={assigning} className="yomi-button yomi-button-secondary"
          aria-label={named(copy.assign, search.name)} onClick={() => void assign(search.id)}>{copy.use}</button>}
        <button type="button" className="yomi-utility-button danger" aria-label={named(copy.remove, search.name)} onClick={() => deleteSavedSearch(search.id)}><X aria-hidden="true" /></button>
      </div>;
    })}
  </div>;
  const pins = experience.sourcePins[key] ?? experience.sourcePins[backend.key] ?? [];
  const matches = sources.filter(source => (source.name + " " + source.lang).toLowerCase().includes(filter.trim().toLowerCase()));
  const groups = groupReadingSources(matches, pins, experience.recentSources[key] ?? experience.recentSources[backend.key] ?? []);
  const featured = filter ? undefined : groups.lastUsed[0] ?? (backend.isDemo ? sources[0] : groups.pinned[0]);
  const visibleIds = new Set(sources.map(source => String(source.id)));
  const pinnedIds = pins.filter(id => visibleIds.has(id));
  const unavailable = scope === "pins" ? !pinnedIds.length : !!scope && !visibleIds.has(scope);
  const search = (value: string) => {
    const query = value.trim();
    if (!query || unavailable) return;
    if (scope && scope !== "pins") {
      navigate(buildSourceBrowsePath(scope, query));
      return;
    }
    const params = new URLSearchParams({ q: query });
    if (scope) pinnedIds.forEach(id => params.append("source", id));
    navigate("/browse/search?" + params);
  };
  const directory = useRef<HTMLDivElement>(null);
  const movingPin = useRef<{ id:string; top:number; keyboard:boolean }>();
  useLayoutEffect(() => {
    const move = movingPin.current;
    movingPin.current = undefined;
    if (!move || !directory.current) return;
    // A move between groups replaces the row. Follow the same source ID even
    // when names repeat, without scrolling a pointer user away from the list.
    const target = Array.from(directory.current.querySelectorAll<HTMLButtonElement>("[data-source-pin]"))
      .find(button => button.dataset.sourcePin === move.id);
    const row = target?.closest<HTMLElement>(".yomi-catalog-item");
    if (!target || !row) return;
    const offset = move.top - target.getBoundingClientRect().top;
    if (move.keyboard && document.activeElement === document.body) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
    if (!offset || useSettingsStore.getState().reducedMotion ||
        matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Animate the artwork and name only. Keep the hit areas still for reversal.
    const distance = Math.max(-24, Math.min(24, offset));
    for (const part of row.querySelectorAll<HTMLElement>(".yomi-catalog-icon, .yomi-catalog-copy")) {
      part.animate(
        [{ translate: "0 " + distance + "px" }, { translate: "none" }],
        { duration: 180, easing: "cubic-bezier(.2,.7,.2,1)" },
      );
    }
  }, [pins]);

  const sourceRows = (items: SourceSummary[]) => <div className="yomi-catalog yomi-source-catalog">{items.map((source) => {
    const id = String(source.id), pinned = pins.includes(id);
    const icon = source.iconUrl ? source.iconUrl.startsWith("http") ? source.iconUrl : `${backend.serverBaseUrl}${source.iconUrl.startsWith("/") ? "" : "/"}${source.iconUrl}` : undefined;
    return <div key={id} className="yomi-catalog-item">
      <Link to={`/browse/${id}`} className="flex min-w-0 flex-1 items-center gap-4" aria-label={named(copy.browse, source.name)}>
        <div className="yomi-catalog-icon">{icon ? <LibraryCover cache={false} src={icon} alt="" className="h-full w-full object-cover" loading="lazy" onError={(event) => { event.currentTarget.style.display = "none"; }} /> : <Globe aria-hidden="true" />}</div>
        <div className="yomi-catalog-copy"><strong dir="auto">{source.name}</strong><small>{source.lang === "localsourcelang" ? copy.localBooks : languageLabel(copy, source.lang)}{groups.lastUsed[0] === source && !experience.incognito && <span role="region" aria-label={copy.lastUsed}> · {t("recent_source")}<span className="sr-only"> {source.name}</span></span>}</small></div>
      </Link>
      {source.supportsLatest && <Link className="yomi-utility-button yomi-source-latest" to={`/browse/${id}?listing=latest`} aria-label={named(copy.latestFrom, source.name)}>{copy.latest}</Link>}
      {source.isConfigurable && <Link to={`/browse/source/${id}/settings`} className="yomi-utility-button" aria-label={named(copy.preferences, source.name)}><Settings aria-hidden="true" /></Link>}
      <button type="button" className={`yomi-utility-button ${pinned ? "is-pinned" : ""}`} aria-pressed={pinned} aria-label={named(pinned ? copy.unpin : copy.pin, source.name)} data-source-pin={id} onClick={event => {
        movingPin.current = { id, top: event.currentTarget.getBoundingClientRect().top, keyboard: event.detail === 0 };
        toggleSourcePin(key, id, pins);
      }}>{pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}</button>
    </div>;
  })}</div>;
  if (sourcesQuery.isPending) return <div className="yomi-workspace"><Waiting message="loading_sources" shape="rows"/></div>;
  if (sourcesQuery.isError) return <div className="yomi-workspace"><div className="yomi-route-empty"><Globe aria-hidden="true" /><h2>{t("sources_unavailable")}</h2><p>{t("discover_search_hint")}</p><button className="yomi-button yomi-button-primary" onClick={() => void sourcesQuery.refetch()}>{t("retry")}</button><SettingsLink className="yomi-button yomi-button-secondary" to="/settings/connection">{t("connection_settings")}</SettingsLink></div></div>;
  return <div ref={directory} className="yomi-workspace discover">
    <header className="yomi-workspace-head"><div><h1>{t("discover")}</h1></div><div className="flex flex-wrap items-center justify-end gap-2">
      {installed.length > 0 && <button className="yomi-button yomi-button-secondary" aria-haspopup="dialog"
        onClick={() => setOrganizing(true)}>{copy.visibility}{visibility.length ? " · " + sources.length + "/" + installed.length : ""}</button>}
      {!!installed.length && <Link to="/browse/extensions" className="yomi-button yomi-button-secondary"><Puzzle aria-hidden="true" />{t("shelf_sources")}</Link>}
      <Link to="/browse/extension-repos" className="yomi-icon-button" aria-label={t("manage_stores")}><RadioTower aria-hidden="true" /></Link>
      <SettingsLink to="/settings/browse" className="yomi-icon-button" aria-label={t("browsing_preferences")}><Settings aria-hidden="true" /></SettingsLink>
    </div></header>
    {organizing && <Suspense fallback={<p role="status">{copy.loading}</p>}>
      <SourceVisibility sources={installed} value={visibility} close={() => setOrganizing(false)} save={next => {
        updateExperience(current => ({ sourceVisibility: { ...current.sourceVisibility, [key]: next } }));
        setOrganizing(false);
      }} />
    </Suspense>}
    {!!sources.length && <form className="bookstreet" onSubmit={event => {
      event.preventDefault();
      search(String(new FormData(event.currentTarget).get("title")));
    }}>
      <h2>{intro}<em>{emphasis}</em>{outro}</h2>
      <div><Search aria-hidden="true" /><input value={quickTitle} onChange={e => setQuickTitle(e.target.value)} autoFocus={!!quickTitle} type="search" name="title" required dir="auto" aria-label={copy.titles} placeholder={copy.placeholder} />
        <button className="yomi-button yomi-button-primary" aria-label={t("search")} disabled={unavailable}><ArrowRight /></button>
      </div>
      <div className="discover-scope">
        <Globe aria-hidden="true" />
        <ThemedSelect aria-label={copy.scope} value={scope} onValueChange={scope=>setBrowse({scope})}>
          <option value="">{visibility.length ? copy.visible : t("lib_sources")}</option>
          <option value="pins" disabled={!pinnedIds.length}>{t("pinned_sources")}</option>
          {unavailable && scope !== "pins" && <option value={scope} disabled>{copy.unavailable}</option>}
          {sources.map(source => <option key={String(source.id)} value={String(source.id)}>{source.name} · {languageLabel(copy, source.lang)}</option>)}
        </ThemedSelect>
      </div>
      {unavailable && <p role="status">{copy.choose}</p>}
    </form>}
    {sources.some(source => source.lang === "localsourcelang") && <div className="yomi-discover-guide"><BookOpen aria-hidden="true" /><div><h2>{t("discover_local_title")}</h2><p>{t(sources.length===1?"shelf_extension":"discover_local_hint")}</p></div><SettingsLink className="yomi-button yomi-button-secondary" to="/settings/advanced">{t("import_options")}</SettingsLink></div>}
    {sources.length > 1 && <div className="discover-filter">
      <input className="yomi-field" type="search" dir="auto" placeholder={copy.filterHint} aria-label={copy.filter} value={filter} onChange={event => setBrowse({filter:event.target.value})} />
      {!matches.length && <p role="status">{copy.noMatch}</p>}
    </div>}
    {groups.pinned.length > 0 && <section aria-label={t("pinned_sources")}><h2 className="yomi-section-label mb-4">{t("pinned_sources")}</h2>{sourceRows(groups.pinned)}</section>}
    {featured && !experience.incognito && !featured.isNsfw && featured.lang !== "localsourcelang" &&
      <Popular backend={backend} source={featured} />}
    {currentSearches.length > 0 && <section aria-label={t("pinned_searches")}>
      <h2 className="yomi-section-label mb-4">{t("pinned_searches")}</h2>{savedRows(currentSearches)}
    </section>}
    {olderSearches.length > 0 && <details className="yomi-surface p-4">
      <summary className="cursor-pointer font-semibold">{copy.older}</summary>
      <p className="mb-4 mt-2 text-sm text-slate-400">{copy.olderHint}</p>
      {savedRows(olderSearches, true)}
    </details>}
    {groups.languages.map(({ language, items }) => <section key={language} aria-label={named(copy.group, languageLabel(copy, language))}><h2 className="yomi-section-label mb-4">{languageLabel(copy, language)}</h2>{sourceRows(items)}</section>)}
    {!sources.length && installed.length > 0 && <div className="yomi-route-empty">
      <h2>{copy.allHidden}</h2><button className="yomi-button yomi-button-secondary" onClick={() => setOrganizing(true)}>{copy.reviewVisibility}</button>
    </div>}
    {installed.length === 0 && <div className="yomi-route-empty"><Compass aria-hidden="true" /><h2>{t("no_sources")}</h2><p>{t(experience.applyContentFilterToInstalled ? "discover_preferences_hint" : "shelf_extension")}</p><Link className="yomi-button yomi-button-primary" to="/browse/extensions">{t("shelf_sources")}</Link></div>}
  </div>;
}

function Popular({ backend, source }: { backend: ProgressBackend; source: SourceSummary }) {
  const copy = useDiscoverCopy();
  const client = useQueryClient();
  const { connectionStatus, experience } = useSettingsStore();
  const id = String(source.id);
  const type = FetchSourceMangaType.Popular;
  const profile=useSettingsStore(s=>s.activeProfileId);
  const auth=useDesktopAuthRevision();
  const key = ["source-browse", JSON.stringify([backend.key, backend.libraryId, id, "", null, type, profile, auth]), 1];
  const catalog = useQuery({
    queryKey: key, enabled: backend.isDemo, retry: false,
    queryFn: ({ signal }) => createGraphqlClient(backend.serverBaseUrl + "/api/graphql", { signal, libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live")
      .FetchSourceManga({ input: { source: id, type, page: 1 } }),
  });
  const books = catalog.data?.fetchSourceManga?.mangas.filter(book => !experience.hideLibraryEntries || !book.inLibrary).slice(0, 6);
  const saved = catalogMembership(client, key);
  return <section>
    <div className="popular-head"><h2>{named(copy.popularOn, source.name)}</h2><Link className="yomi-text-link" to={`/browse/${id}`}>{copy.viewAll}</Link></div>
    {books?.length ? <div className="popular-books">{books.map(manga => <MangaCard key={manga.id} manga={manga} serverBaseUrl={backend.serverBaseUrl} onSaved={saved} />)}</div>
      : catalog.isFetching ? <Waiting message="wait_catalog" shape="shelf" />
      : catalog.data ? <p>{copy.emptyPreview}</p>
      : <button className="yomi-text-link" disabled={catalog.isFetching || !backend.isDemo && connectionStatus !== "connected"} onClick={() => void catalog.refetch()}>
        {catalog.isError ? copy.retryPreview : copy.preview}
      </button>}
  </section>;
}

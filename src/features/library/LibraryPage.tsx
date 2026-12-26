import type {ChapterFacts} from "./chapterFacts";
import {SpiritVisit} from "../../components/spirit/EmptySpirit";
import { DeskButton } from "../desk/DeskButton";
import { matchesRule, rulePrefix, useSmartShelves } from "./smartRules";
import { BatchStatus, Opening, Waiting } from "../../components/ui/Waiting";
import { useQuickDraft } from "../../app/quickDraft";
import { bookPolicy } from "../manga/chapterPolicy";
import { bookSequence } from "../reader/readerSequencePolicy";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { groupLibrary, isGroup, librarySearch, type Grouping } from "./libraryFacets";
import { SettingsLink } from "../../components/SettingsLink";
import { LibraryRefresh } from "../../components/library/RefreshActions";
import { lazy, Suspense, useState, useMemo, useEffect, useRef, useLayoutEffect } from "react";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useTranslation } from "../../hooks/useTranslation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RotateCcw, Search, ServerCrash, Settings, X } from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { fetchAllLibrary } from "../../api/library/fetchAllLibrary";
import { libraryFilterChoices } from "./LibraryFilterChoices";
import { LibraryFilters } from "./LibraryFilters";
import { LibraryGrid, LibraryManga } from "./LibraryGrid";

const BulkCategoryModal = lazy(async () => ({ default: (await import("../../components/library/BulkCategoryModal")).BulkCategoryModal }));
import { LibraryList } from "./LibraryList";
import { ContinueReading } from "./ContinueReading";
import { invalidateChapterState } from "../../api/suwayomi/chapterState";
import { libraryInventoryKey, progressBackend, type ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { readProgressHistory, writeChapterProgress } from "../../api/suwayomi/progressSync";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { availabilityCounts, deviceChapterCounts, isAvailabilityFilter, matchesAvailability } from "./downloadAvailability";
import { EMPTY_LIBRARY_FILTERS, normalizeLibraryFilters, type LibraryFilterSet } from "../../stores/experiencePreferences";
import { activeLibraryFilterCount, compareLibraryBooks, inCompletedCollection, inReadingCollection, librarySortScope, libraryTraits, matchesLibraryPreferences, validLibrarySort } from "./libraryPreferences";
import { getProgressHeads } from "../../api/suwayomi/progressStorage";
import { fetchBookmarkMembership } from "../../api/library/fetchBookmarkMembership";
import { parseHistoryTimestamp } from "../history/historyModel";
import { isMetadataSnapshot, markMetadataSnapshot } from "../../api/suwayomi/libraryMetadata";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { useBookListView, useWorkspace } from "../../app/BookNavigation";
import { useRangeSelection } from "../../hooks/useRangeSelection";
import { LibraryMetadataFilters } from "./LibraryMetadataFilters";
import { libraryCardReading } from "./libraryCardReading";
import { filterLibraryMetadata, hasMetadataFilters, metadataFilters, type LibraryMetadataFilters as MetadataFilters } from "./libraryMetadataSearch";

const CategoryDialog = lazy(async () => ({ default: (await import("./CategoryDialog")).CategoryDialog }));
const LabelIndex=lazy(()=>import("../labels/LabelIndex"));
const SmartShelves = lazy(() => import("./SmartShelves"));
const FirstShelf = lazy(() => import("./FirstShelf"));

interface BulkCategorySelection {
  backend: ProgressBackend;
  books: { id: number; title: string; categoryIds: number[] }[];
  categories: { id: number; name: string }[];
}

const secondaryButton = "yomi-button yomi-button-secondary";

export default function LibraryPage() {
  const { t } = useTranslation();
  const { notify } = useFeedback();
  const navigate = useNavigate();
  const location = useLocation();
  const { connectionStatus, activeProfileId, serverBaseUrl, testConnection, mockMode, libraryViewMode:defaultLayout, librarySortMode, librarySortDescending, experience, updateExperience } = useSettingsStore();
  const backend = useProgressBackend();
  const backendKey = backend?.key ?? "";
  const { cachedChapters, cachedChapterIds, loadCachedChapters, downloadChapter } = useDownloadStore();
  const queryClient = useQueryClient();

  const shelfKey = JSON.stringify([activeProfileId, backendKey, backend?.libraryId]);
  const ruleOwner = backend && (backend.isDemo || backend.libraryId) && !experience.incognito ? shelfKey : "";
  const {rules,raw,update,refresh} = useSmartShelves(ruleOwner);
  const [editor,setEditor] = useState("");
  const searchScope = shelfKey;
  const workspace=useWorkspace();
  const [labelOwner,showLabels]=useState<symbol>();
  if(labelOwner && labelOwner!==workspace.token)showLabels(undefined);
  const {shelves,privateMode}=workspace;
  const canScope = mockMode || !!backend?.libraryId;
  const persist = !privateMode && !!activeProfileId && canScope;
  const prefs = persist ? experience.libraryViews[shelfKey] : undefined;
  const [local,setLocal]=useState<{owner:symbol;layout?:typeof defaultLayout;sort?:{mode:typeof librarySortMode;descending:boolean};filters?:LibraryFilterSet}>();
  if(local && local.owner!==workspace.token)setLocal(undefined);
  const transient = local?.owner===workspace.token ? local : undefined;
  const libraryViewMode=transient?.layout ?? prefs?.layout ?? defaultLayout;
  const setLibraryViewMode=(layout:typeof defaultLayout)=>persist ?
    updateExperience(current=>({libraryViews:{...current.libraryViews,[shelfKey]:{...current.libraryViews[shelfKey],layout}}})) :
    setLocal({...transient,owner:workspace.token,layout});
  const [{ searchQuery, searchProfile, activeCategoryId, grouping, shuffleSeed, toolsFor, compact }, setView] = useBookListView({
    searchProfile: searchScope, shuffleSeed: Date.now(), grouping: "collections" as Grouping, compact: false, toolsFor: "", searchQuery: "", activeCategoryId: (prefs?.home || null) as string | number | null });
  if (searchProfile !== searchScope) setView({ searchQuery: "", activeCategoryId: null, searchProfile: searchScope });
  useQuickDraft(searchQuery => setView({ searchQuery }));
  const home = isGroup(activeCategoryId) ? "" : String(activeCategoryId??"");
  useEffect(()=>{
    if(!persist || prefs?.home===undefined || prefs.home===home)return;
    updateExperience(current=>current.libraryViews[shelfKey]?.home===undefined || current.incognito || current.privacyCurtain ? {} :
      {libraryViews:{...current.libraryViews,[shelfKey]:{...current.libraryViews[shelfKey],home}}});
  },[persist,shelfKey,home,prefs?.home,updateExperience]);
  const activeRule = rules?.find(rule => rule.id === activeCategoryId);
  useEffect(()=>{
    if (String(activeCategoryId).startsWith(rulePrefix) && !activeRule && (rules && ruleOwner || experience.incognito)) setView({activeCategoryId:null});
  },[activeRule,activeCategoryId,ruleOwner,rules,experience.incognito]);
  const [today,updateDay]=useState(Date.now);
  useEffect(()=>{
    if (!activeRule?.idle) return;
    const check=()=>updateDay(Date.now());
    check();
    window.addEventListener("focus",check);
    const timer=setInterval(check,3600000);
    return ()=>{window.removeEventListener("focus",check);clearInterval(timer)};
  },[activeRule]);
  useEffect(()=>{
    setEditor("");
  },[ruleOwner]);
  const [searchParams, setSearchParams] = useSearchParams();
  const metadata = useMemo(() => metadataFilters(searchParams), [searchParams]);
  const detailFilters = Object.values(metadata).filter(value => value.trim()).length;
  const metadataActive = hasMetadataFilters(metadata);
  const changeMetadata = (patch: Partial<MetadataFilters>) => setSearchParams((current) => {
    const next = new URLSearchParams(current);
    for (const [field, value] of Object.entries(patch)) {
      if (value) next.set(field, value);
      else next.delete(field);
    }
    return next;
  }, { replace: true, preventScrollReset: true, state:{editView:location.key} });
  const separate = canScope && experience.perCategoryFilters && /^\d+$/.test(String(activeCategoryId));
  const filterKey = separate ? librarySortScope(shelfKey, activeCategoryId) : shelfKey;
  const filterChoices = normalizeLibraryFilters(transient?.filters ?? experience.libraryFilters[filterKey]);
  if (experience.downloadedOnly && !transient?.filters) filterChoices.downloaded = "include";
  const activeFilterCount = activeLibraryFilterCount(filterChoices);
  const changeFilters = (value: LibraryFilterSet) => privateMode ? setLocal({...transient,owner:workspace.token,filters:value}) : updateExperience(current => {
    const downloadedOnly = current.downloadedOnly && value.downloaded === "include";
    const downloaded = downloadedOnly ? current.libraryFilters[filterKey]?.downloaded ?? "any" : value.downloaded;
    return { downloadedOnly, libraryFilters: { ...current.libraryFilters, [filterKey]: { ...value, downloaded } } };
  });
  const sortScope = experience.perCategorySort ? librarySortScope(shelfKey, isGroup(activeCategoryId) ? "smart:" + grouping : activeCategoryId) : shelfKey;
  const savedSort = transient?.sort ?? experience.categorySorts[sortScope];
  const sortMode = validLibrarySort(savedSort?.mode) ? savedSort.mode : validLibrarySort(librarySortMode) ? librarySortMode : "title";
  const sortDescending = savedSort?.descending ?? librarySortDescending;
  const changeSort=(mode:typeof librarySortMode, descending:boolean)=>privateMode ?
    setLocal({...transient,owner:workspace.token,sort:{mode,descending}}) :
    updateExperience(current=>({categorySorts:{...current.categorySorts,[sortScope]:{mode,descending}}}));
  const changeSortMode = (mode: typeof librarySortMode) => changeSort(mode,sortDescending);
  const changeSortDirection = (descending: boolean) => changeSort(sortMode,descending);
  const clearDetails = () => changeMetadata({ creator: "", genre: "", source: "", tracking: "" });
  const filterTrigger=useRef<HTMLButtonElement>(null);
  const focusFilters = () => filterTrigger.current?.focus({preventScroll:true});
  function filterButton(field: string, label: string, remove: () => void) {
    return <button key={field} type="button" aria-label={t("lib_remove",{name:label})} data-tooltip={label}
      onClick={event => {
        const button = event.currentTarget;
        const adjacent = button.nextElementSibling ?? button.previousElementSibling;
        if (adjacent instanceof HTMLButtonElement && !adjacent.classList.contains("yomi-text-link")) {
          adjacent.focus({ preventScroll: true });
        } else focusFilters();
        remove();
      }}><span>{label}</span><X aria-hidden="true" /></button>;
  }
  const clearLibraryFilters = () => {
    setView({ searchQuery: "", activeCategoryId: separate && (activeFilterCount || metadataActive || searchQuery) ? activeCategoryId : null });
    if (activeFilterCount) changeFilters({ ...EMPTY_LIBRARY_FILTERS });
    if (metadataActive) clearDetails();
  };
  const [isCategoryDialogOpen, setIsCategoryDialogOpen] = useState(false);

  // Bulk Select States
  const [downloadLimit, setDownloadLimit] = useState("0");
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [bulkCategories, setBulkCategories] = useState<BulkCategorySelection | null>(null);

  useEffect(() => {
    loadCachedChapters();
  }, [loadCachedChapters]);

  // Recreate SDK instance if URL changes
  const sdk = useMemo(() => {
    const cleanUrl = serverBaseUrl.replace(/\/$/, "");
    return createGraphqlClient(`${cleanUrl}/api/graphql`, undefined, mockMode ? "demo" : "live");
  }, [serverBaseUrl, mockMode, backend?.libraryId]);

  // A persisted Web connection can predate the first library marker.
  // Do not request two inventories on either side of that identity check.
  const connected = connectionStatus === "connected";
  const checkingIdentity = !canScope && (connected || connectionStatus === "testing");
  const loadShelf = !!serverBaseUrl && !checkingIdentity;

  // Fetch Categories
  const { data: catData, isLoading: catLoading } = useQuery({
    queryKey: ["categories", serverBaseUrl, mockMode, backend?.libraryId],
    queryFn: () => sdk.GetCategories(),
    retry: (attempt) => cachedChapters.length === 0 && attempt < 2,
    enabled: loadShelf,
    staleTime: 1000 * 60 * 5,
  });

  // Fetch Library
  const {
    data: libData,
    isLoading: libLoading,
    isError: libError,
    refetch: refetchLibrary,
  } = useQuery({
    queryKey: libraryInventoryKey(serverBaseUrl, mockMode, backend?.libraryId, activeProfileId),
    structuralSharing: false,
    retry: (attempt) => cachedChapters.length === 0 && attempt < 2,
    queryFn: async () => {
      const nodes = await fetchAllLibrary(sdk, {
        inLibrary: { equalTo: true },
      });
      const value = { mangas: { nodes } };
      return isMetadataSnapshot(nodes) ? markMetadataSnapshot(value) : value;
    },
    enabled: loadShelf,
  });

  const isLoading = checkingIdentity || catLoading || libLoading;

  // Extract and format categories
  const categories = useMemo(() => {
    if (!catData?.categories?.nodes) return [];
    const uniqueById = new Map<string | number, NonNullable<typeof catData.categories.nodes[number]>>();
    for (const node of catData.categories.nodes) {
      if (!node || uniqueById.has(node.id)) continue;
      uniqueById.set(node.id, node);
    }

    const cats = Array.from(uniqueById.values());

    return cats.sort((a, b) => (a.order || 0) - (b.order || 0)).map(cat => ({
      id: cat.id,
      name: cat.name
    }));
  }, [catData]);

  const isOfflineMode = isMetadataSnapshot(libData) || !!(libError && cachedChapters.length > 0);
  const openBulkCategories = () => {
    if (isOfflineMode || !libData || !catData || isMetadataSnapshot(catData)) {
      notify(t("lib_edit"), "info");
      return;
    }
    const ids = new Set(visibleSelection.map(Number));
    const books = libData.mangas.nodes.filter((book) => ids.has(book.id)).map((book) => ({
      id: book.id,
      title: book.title,
      categoryIds: book.categories.nodes.map((category) => category.id),
    }));
    if (!books.length || books.length !== ids.size) {
      notify(t("lib_changed"), "info");
      return;
    }
    setBulkCategories({
      backend: progressBackend(serverBaseUrl, mockMode),
      books,
      categories: categories.map(({ id, name }) => ({ id: Number(id), name })).filter(({ id }) => id > 0),
    });
  };
  const downloadedFallback = isOfflineMode && !libData;
  const demoProgress = useQuery({
    queryKey: mockMode ? ["progress-local", backendKey] : ["demo-progress-inactive"],
    queryFn: () => getProgressHeads(progressBackend(serverBaseUrl, true)),
    enabled: mockMode, retry: false,
  });
  const serverBookmarks = useQuery({ queryKey: ["library-bookmarks", backendKey, shelfKey], queryFn: ({ signal }) => fetchBookmarkMembership(sdk, signal), enabled: !mockMode && filterChoices.bookmarked !== "any" && !isOfflineMode, retry: false });
  const bookmarks = mockMode ? demoProgress : serverBookmarks;
  const bookmarkedIds = useMemo(() => mockMode
    ? new Set(demoProgress.data?.filter((head) => head.patch.isBookmarked).map((head) => head.chapter.mangaId))
    : serverBookmarks.data, [mockMode, demoProgress.data, serverBookmarks.data]);
  const localDownloadCounts = useMemo(() => deviceChapterCounts(cachedChapters), [cachedChapters]);
  const downloadCounts = useMemo(() => {
    const totals: Record<string,number> = {"":0,"smart:reading":0,"smart:completed":0,"smart:plan_to_read":0};
    for (const c of categories) totals[c.id] = 0;
    for (const book of libData?.mangas.nodes ?? []) {
      if (!book) continue;
      totals[""]++;
      if (inReadingCollection(book)) totals["smart:reading"]++;
      if (!book.lastReadChapter) totals["smart:plan_to_read"]++;
      if (inCompletedCollection(book)) totals["smart:completed"]++;
      const ids = book.categories?.nodes?.map(c => c.id) ?? [];
      for (const id of ids.length ? ids : [0]) totals[id] = (totals[id] ?? 0) + 1;
    }
    return { ...(downloadedFallback ? {} : totals), ...availabilityCounts(downloadedFallback
    ? [...new Set(cachedChapters.map((chapter) => chapter.mangaId))].map((id) => ({ id, downloadCount: 0 }))
    : (libData?.mangas.nodes ?? []).filter((manga): manga is NonNullable<typeof manga> => !!manga), localDownloadCounts), ...(isOfflineMode ? { "smart:on_server": undefined } : {}) };
  }, [categories,isOfflineMode, downloadedFallback, cachedChapters, libData, localDownloadCounts]);

  const needsBookmarks = filterChoices.bookmarked !== "any" && !downloadedFallback;
  const bookmarksUnavailable = needsBookmarks && (isOfflineMode || !bookmarkedIds || bookmarks.isError);
  const groups = useMemo(() => groupLibrary(libData?.mangas.nodes ?? [], grouping), [libData, grouping]);
  useEffect(()=>{
    if(activeCategoryId==null || isOfflineMode || isLoading)return;
    const missing=/^\d+$/.test(String(activeCategoryId)) && catData?.categories?.nodes &&
      !isMetadataSnapshot(catData) && !categories.some(c=>String(c.id)===String(activeCategoryId));
    if(missing || (isGroup(activeCategoryId) && libData && !groups.buckets.has(String(activeCategoryId)))){
      setView({activeCategoryId:null});
    }
  },[activeCategoryId,catData,libData,isLoading,isOfflineMode,groups,categories]);
  const matchesSearch = useMemo(() => searchQuery.trim() ? librarySearch(searchQuery, categories) : undefined, [searchQuery, categories]);

  const allBooks = useMemo(() => {
    if (!libData?.mangas?.nodes) return [];

    const uniqueById = new Map<string | number, NonNullable<typeof libData.mangas.nodes[number]>>();
    for (const node of libData.mangas.nodes) {
      if (!node || uniqueById.has(node.id)) continue;
      // Each demo title has a single chapter. The mock server never receives local edits.
      const saved = mockMode && demoProgress.data?.find(({ chapter }) =>
        chapter.mangaId === node.id && chapter.mangaTitle === node.title);
      uniqueById.set(node.id, saved ? { ...node, unreadCount: saved.patch.isRead ? 0 : 1 } : node);
    }

    return Array.from(uniqueById.values());
  },[libData,mockMode,demoProgress.data]);

  const [inspectGaps,setInspectGaps]=useState(false);
  const needGaps=!!activeRule?.gaps || !!editor && inspectGaps;
  const needsFacts=!!ruleOwner && (needGaps || !!activeRule?.run || editor===ruleOwner);
  const [attempt,retryFacts]=useState(0);
  // Discard results synchronously on any inventory, owner or scope change.
  const request=useMemo(()=>needsFacts && backend ? {backend,allBooks,cachedChapters,needGaps} : null,
    [needsFacts,backendKey,ruleOwner,allBooks,cachedChapters,needGaps,attempt]);
  const [scan,scanned]=useState<{request:typeof request; facts?:ChapterFacts}>();
  useEffect(()=>{
    if(!request){scanned(undefined);return}
    const task=new AbortController();
    void import("./chapterFacts").then(({chapterFacts})=>chapterFacts(request.backend,request.allBooks,
      request.cachedChapters,request.needGaps,task.signal)).then(facts=>{
        if(!task.signal.aborted)scanned({request,facts});
      },()=>{if(!task.signal.aborted)scanned({request})});
    return ()=>task.abort();
  },[request]);
  const facts=scan?.request===request?scan?.facts:undefined;
  const scanError=!!request && scan?.request===request && !facts;
  const checking=!!(activeRule?.run || activeRule?.gaps) && !facts && !!request;
  const retryScan=()=>retryFacts(n=>n+1);

  // Extract and filter mangas
  const mangas: LibraryManga[] = useMemo(() => {
    if (bookmarksUnavailable || (isOfflineMode && filterChoices.completed !== "any")) return [];
    if (downloadedFallback) {
      if (metadataActive || (activeCategoryId !== null && !isAvailabilityFilter(activeCategoryId))) return [];
      const byId = new Map<number, LibraryManga & { bookmarked: boolean }>();
      for (const chapter of cachedChapters) {
        const id = chapter.mangaId;
        const book = byId.get(id) ?? { id, title: chapter.mangaTitle, thumbnailUrl: undefined,
          unreadCount: 0, totalChapters: 0, hasStartedReading: false, bookmarked: false };
        book.totalChapters = (book.totalChapters ?? 0) + 1;
        if (chapter.isRead) book.hasStartedReading = true;
        else book.unreadCount++;
        if (chapter.isBookmarked) book.bookmarked = true;
        byId.set(id, book);
      }
      return [...byId.values()].filter(book => activeCategoryId !== "smart:on_server" &&
        (!matchesSearch || matchesSearch(book)) &&
        matchesLibraryPreferences({ downloaded: true, unread: book.unreadCount > 0, started: book.hasStartedReading,
          bookmarked: book.bookmarked, completed: false }, filterChoices));
    }

    let filtered = filterLibraryMetadata(allBooks, metadata);


    // Apply front-end category filtering
    if (activeCategoryId !== null && activeCategoryId !== undefined) {
      if (String(activeCategoryId).startsWith(rulePrefix)) {
        if (!activeRule) return [];
        filtered=filtered.filter(book => matchesRule(book,activeRule,localDownloadCounts.get(String(book.id))??0,today,facts));
      } else if (isGroup(activeCategoryId)) {
        const group = groups.buckets.get(String(activeCategoryId));
        filtered = filtered.filter(book => group?.members.has(book.id));
      } else if (activeCategoryId === "smart:reading") {
        filtered = filtered.filter(inReadingCollection);
      } else if (activeCategoryId === "smart:plan_to_read") {
        filtered = filtered.filter((m) => m.lastReadChapter === null || m.lastReadChapter === undefined);
      } else if (activeCategoryId === "smart:completed") {
        filtered = filtered.filter(inCompletedCollection);
      } else if (isAvailabilityFilter(activeCategoryId)) {
        filtered = filtered.filter((m) => matchesAvailability(activeCategoryId, (localDownloadCounts.get(String(m.id)) ?? 0) > 0, (m.downloadCount ?? 0) > 0));
      } else {
        filtered = filtered.filter((m) => {
          const catIds = m.categories?.nodes?.map(c => c?.id) || [];
          if (activeCategoryId === 0 || activeCategoryId === "0") {
            return catIds.length === 0 || catIds.includes(0);
          } else {
            return catIds.some(id => String(id) === String(activeCategoryId));
          }
        });
      }
    }

    // Apply front-end search filter
    filtered = filtered.filter(manga => {
      if (filterChoices.completed !== "any" && (!manga.status || manga.status === "UNKNOWN")) return false;
      const copies = localDownloadCounts.get(String(manga.id)) ?? 0;
      return matchesLibraryPreferences(libraryTraits(manga, copies, bookmarkedIds?.has(manga.id) ?? false), filterChoices);
    });
    if (matchesSearch) filtered = filtered.filter(matchesSearch);

    return filtered.map((m) => ({
      id: m.id,
      title: m.title,
      thumbnailUrl: m.thumbnailUrl,
      unreadCount: m.unreadCount,
      hasStartedReading: !!m.lastReadChapter?.id,
      totalChapters: m.chapters?.totalCount,
      lastReadAt: parseHistoryTimestamp(m.latestReadChapter?.lastReadAt),
      latestUpdateAt: parseHistoryTimestamp(m.latestUploadedChapter?.uploadDate),
      fetchedAt: parseHistoryTimestamp(m.latestFetchedChapter?.fetchedAt),
      addedAt: parseHistoryTimestamp(m.inLibraryAt),
    }));
  }, [allBooks, activeRule, facts, today, groups, matchesSearch, bookmarksUnavailable, isOfflineMode, downloadedFallback, cachedChapters, activeCategoryId, localDownloadCounts, mockMode, demoProgress.data, bookmarkedIds, metadata, metadataActive, JSON.stringify(filterChoices)]);

  const gridReading = !experience.incognito && libraryViewMode === "grid" && !isSelectMode;
  const { data: readingHistory } = useQuery({
    queryKey: ["history", "local", serverBaseUrl, mockMode],
    queryFn: () => readProgressHistory(progressBackend(serverBaseUrl, mockMode)),
    enabled: gridReading && !!serverBaseUrl,
  });
  const cardReading = useMemo(() => gridReading
    ? libraryCardReading(downloadedFallback ? mangas : libData?.mangas.nodes ?? [], readingHistory ?? [], mockMode)
    : undefined, [gridReading, downloadedFallback, mangas, libData, readingHistory, mockMode]);

  const displayMangas = useMemo(() => {
    return [...mangas].sort((a, b) => compareLibraryBooks(a, b, sortMode, sortDescending, shuffleSeed));
  }, [sortDescending, sortMode, mangas, shuffleSeed]);

  const visibleIds = useMemo(() => displayMangas.map(({ id }) => id), [displayMangas]);
  const { selected: selectedMangaIds, visible: visibleSelection, allVisible, toggle, toggleVisible, invertVisible, remove, clear } = useRangeSelection(visibleIds,
    JSON.stringify([shelfKey, searchQuery, activeCategoryId, activeRule, filterChoices, metadata, sortMode, sortDescending, shuffleSeed]));

  // A range must never carry over to another profile with overlapping book IDs.
  const [selectionOwner, setSelectionOwner] = useState(workspace.token);
  if (selectionOwner !== workspace.token) {
    setSelectionOwner(workspace.token);
    setIsSelectMode(false);
    setBulkCategories(null);
    setDownloadLimit("0");
    clear();
  }

  const selectionFocus = useRef<{owner: typeof workspace.token; id?: string}>();
  const handleToggleSelectManga = (mangaId: string | number, extend = false) => {
    if (!isSelectMode) selectionFocus.current = { owner: workspace.token, id: String(mangaId) };
    setIsSelectMode(true);
    toggle(mangaId, extend);
  };

  const handleClearSelection = () => {
    setIsSelectMode(false);
    setDownloadLimit("0");
    clear();
  };

  const finishVisibleSelection = () => {
    remove(visibleSelection);
    if (selectedMangaIds.size === visibleSelection.length) setIsSelectMode(false);
  };

  const [batch, reportBatch] = useState<{owner:string;done:number;total:number;queue:boolean}>();
  const batchId = useRef(0);
  const runBatch = async (queue: boolean, run: (advance:()=>void)=>Promise<void>) => {
    if (!visibleSelection.length || batch?.owner===shelfKey) return;
    const id = ++batchId.current;
    const job = {owner:shelfKey, done:0, total:visibleSelection.length, queue};
    reportBatch(job);
    try {
      await run(()=>{ if (id===batchId.current) reportBatch(current => current && {...current,done:current.done+1}); });
    } finally {
      if (id===batchId.current) reportBatch(undefined);
    }
  };
  const bulkDownloadSelected = async (advance:()=>void) => {
    const backend = progressBackend(serverBaseUrl, mockMode);
    const device = isTauri() || backend.isDemo;
    const limit = Number(downloadLimit);
    finishVisibleSelection();
    setDownloadLimit("0");
    let requested = 0, failures = 0;
    const pending = new Set<number>();
    if (!device) {
      try {
        const { downloadStatus } = await sdk.GetDownloadStatus();
        for (const job of downloadStatus.queue) pending.add(job.chapter.id);
      } catch {
        notify(t("lib_queue"), "error");
        return;
      }
    }
    for (const mangaId of visibleSelection) {
      if (!isSelectedLibrary(backend)) return;
      try {
        const details = await sdk.GetMangaDetails({ id: Number(mangaId) });
        const book = details.manga;
        if (!book || book.id !== Number(mangaId) || !book.inLibrary || isMetadataSnapshot(details)) {
          failures++;
          continue;
        }
        if (!device && String(book.sourceId) === "0") continue;
        const nodes = book.chapters.nodes;
        const policy = bookPolicy(useSettingsStore.getState().chapterPolicies, backend, mangaId);
        const ordered = limit ? bookSequence(nodes.map(ch => ({ ...ch, uploadDate: String(ch.uploadDate ?? "") })), { ...policy, filter: "unread" }, cachedChapterIds) : nodes;
        let sent = 0;
        for (const ch of ordered) {
          if (!isSelectedLibrary(backend)) return;
          const { cachedChapterIds: saved, activeDownloads } = useDownloadStore.getState();
          const active = activeDownloads[ch.id]?.status;
          if (ch.isRead || pending.has(ch.id) || (device ? saved.has(ch.id) || active === "queued" || active === "downloading" : ch.isDownloaded)) continue;
          await downloadChapter(ch.id, book.title, backend);
          pending.add(ch.id);
          requested++;
          if (++sent === limit) break;
        }
      } catch {
        failures++;
      } finally { advance(); }
    }
    if (!isSelectedLibrary(backend)) return;
    if (failures) notify(t(failures===1?"lib_partial_one":"lib_partial",{count:failures}), "error");
    else notify(requested ? t("lib_sent") : t("lib_empty"), "info");
  };

  const bulkMarkReadStatus = async (isRead: boolean, advance:()=>void) => {
    const currentProfile = () => activeProfileId === useSettingsStore.getState().activeProfileId;
    const backend = progressBackend(serverBaseUrl, mockMode);
    let failed = 0;
    finishVisibleSelection();
    
    for (const mangaId of visibleSelection) {
      if (!currentProfile() || !isSelectedLibrary(backend)) return;
      try {
        const details = await sdk.GetMangaDetails({ id: parseInt(String(mangaId)) });
        if (!currentProfile() || !isSelectedLibrary(backend)) return;
        const nodes = details.manga?.chapters?.nodes ?? [];
        const targetChapters = nodes.filter(n => n.isRead !== isRead);
        
        await Promise.all(
          targetChapters.map(async (ch) => {
            const patch = { isRead, lastPageRead: isRead ? Math.max(0, (ch.pageCount || 1) - 1) : 0 };
            await writeChapterProgress(backend, Number(ch.id), patch);
          })
        );
      } catch (err) {
        failed += 1;
        console.error("Bulk mark read status failed for manga:", mangaId, err);
      } finally { advance(); }
    }
    
    await invalidateChapterState(queryClient);
    if (failed) notify(t(failed===1?"lib_failed_one":"lib_failed",{count:failed}), "error");
  };

  // Keep independent shelf positions across primary navigation. NavigationScroll handles
  // route changes. Never restore a different search, profile or layout.
  const list = useRef<HTMLDivElement>(null);
  // Secondary-click replaces a link with a selection button in the grid.
  // Follow the book across that replacement, never across a profile change.
  useLayoutEffect(() => {
    const target = selectionFocus.current;
    selectionFocus.current = undefined;
    if (!target || target.owner !== workspace.token || !list.current) return;
    const key = isSelectMode ? "data-select-book" : "data-book-link";
    const book = target.id && list.current.querySelector<HTMLElement>(`[${key}="${CSS.escape(target.id)}"]`);
    (book || filterTrigger.current)?.focus({preventScroll:!!book});
  }, [isSelectMode, workspace.token]);

  const pendingShelf = useRef(false);
  const shelfPosition = JSON.stringify([shelfKey, grouping, activeCategoryId, activeRule, searchQuery, metadata, filterChoices,
    sortMode, sortDescending, libraryViewMode, experience.incognito]);
  const selectShelf = (id: string | number | null) => {
    if (String(id ?? "") !== String(activeCategoryId ?? "")) {
      const positions = shelves;
      if (!privateMode) positions.set(shelfPosition,window.scrollY);
      if (positions.size > 60) positions.delete(positions.keys().next().value!);
      pendingShelf.current = true;
    }
    setView({ activeCategoryId:id, grouping:id && !isGroup(id) ? "collections" : grouping });
  };
  useLayoutEffect(() => {
    if (!pendingShelf.current || checking || isLoading || needsBookmarks && bookmarks.isPending) return;
    pendingShelf.current = false;
    window.scrollTo({top:shelves.get(shelfPosition) ?? 0,behavior:"instant"});
    if (list.current && !experience.incognito && !useSettingsStore.getState().reducedMotion &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      list.current.getAnimations().forEach(animation=>animation.cancel());
      list.current.animate([{opacity:.6,translate:"0 4px"},{opacity:1,translate:"none"}],{duration:160,easing:"ease-out"});
    }
  },[shelfPosition,checking,isLoading,needsBookmarks,bookmarks.isPending,experience.incognito]);

  // Only retain a previously verified inventory from this exact shelf.
  // Never replace a missing inventory or an offline snapshot with old data.
  const verifiedShelf = useRef<{ key: string; inventory: typeof libData }>();
  useLayoutEffect(() => {
    if (mockMode || isOfflineMode || libError || !libData || !backend?.libraryId ||
        libData.mangas.nodes.length > 1 || connectionStatus === "disconnected") {
      verifiedShelf.current = undefined;
    } else if (connected) {
      verifiedShelf.current = { key: shelfKey, inventory: libData };
    } else if (verifiedShelf.current?.key !== shelfKey || verifiedShelf.current.inventory !== libData) {
      verifiedShelf.current = undefined;
    }
  }, [connectionStatus, isOfflineMode, libError, libData, mockMode, backend?.libraryId, shelfKey]);

  if (!serverBaseUrl) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-ink-950 p-6 text-center text-slate-300">
        <ServerCrash className="mb-4 h-12 w-12 text-slate-600" />
        <p className="text-lg font-medium">{t("shell_connect_library")}</p>
        <p className="mt-2 max-w-md text-sm text-slate-500">
          {t("lib_connect")}
        </p>
        <SettingsLink
          to="/settings/connection"
          className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-yomi-jade px-4 text-sm font-semibold text-ink-950 transition hover:bg-yomi-jade/90"
        >
          <Settings className="h-4 w-4" />
          {t("settings")}
        </SettingsLink>
      </div>
    );
  }

  if (libError && !isOfflineMode) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-ink-950 p-6 text-center text-red-400">
        <ServerCrash className="mb-4 h-12 w-12 opacity-80" />
        <p className="text-lg font-medium" role="alert">{t("library_unreachable")}</p>
        <p className="mt-2 max-w-md text-sm leading-6 text-red-400/70">
          {t("library_check_connection")}
        </p>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <button
            onClick={() => refetchLibrary()}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-yomi-jade px-4 text-sm font-semibold text-ink-950 transition hover:bg-yomi-jade/90"
          >
            <RotateCcw className="h-4 w-4" />
            {t("retry")}
          </button>
          <SettingsLink
            to="/settings/connection"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-white/10 px-4 text-sm font-semibold text-red-200 transition hover:bg-white/5"
          >
            <Settings className="h-4 w-4" />
            {t("connection_settings")}
          </SettingsLink>
        </div>
      </div>
    );
  }

  const count = displayMangas.length;
  const filtersApplied = searchQuery.trim() || metadataActive || activeCategoryId !== null || activeFilterCount > 0;
  // Only a complete live inventory can establish a first shelf.
  const inventory = libData?.mangas.nodes;
  if (inventory && inventory.length <= 1 && inventory.length === count && toolsFor !== shelfKey &&
      !isLoading && !libError && !isOfflineMode && !mockMode &&
      (connected || verifiedShelf.current?.key === shelfKey && verifiedShelf.current.inventory === libData) &&
      backend?.libraryId && !filtersApplied && !isSelectMode && !isCategoryDialogOpen && !bulkCategories &&
      (!count || libraryViewMode === "grid")) {
    const book = inventory[0];
    return <Suspense fallback={<div className="yomi-launch" role="status">{t("wait_library")}</div>}>
      <LibraryRefresh />
      <FirstShelf key={shelfKey} book={book} reading={book && cardReading?.get(book.id)} tools={() => setView({ toolsFor: shelfKey })} />
    </Suspense>;
  }
  const search = <label className="yomi-search"><Search aria-hidden="true" /><input type="search" dir="auto" aria-label={t("search_library")} placeholder={isOfflineMode ? t("lib_titles") : t("lib_query")} value={searchQuery} onChange={(event) => setView({ searchQuery: event.target.value })} /></label>;
  const countLabel = filtersApplied ? count === 1 ? "library_shown_one" : "library_shown_many"
    : downloadedFallback ? count === 1 ? "library_saved_one" : "library_saved_many"
    : count === 1 ? "library_collection_one" : "library_collection_many";

  return (
    <div className="yomi-library-page" onKeyDown={event => {
      if (!isSelectMode || event.key !== "Escape" || event.defaultPrevented || event.repeat ||
          event.nativeEvent.isComposing || event.keyCode === 229 || batch?.owner === shelfKey ||
          !(event.target instanceof HTMLElement) || !event.currentTarget.contains(event.target) ||
          event.target.closest('[aria-modal="true"],[role="listbox"],[aria-expanded="true"]') ||
          (event.target instanceof HTMLInputElement && event.target.value)) return;
      event.preventDefault();
      event.stopPropagation();
      selectionFocus.current = {owner:workspace.token, id:event.target.dataset.selectBook
        ?? event.target.dataset.bookLink ?? visibleSelection[0]?.toString()};
      handleClearSelection();
    }}>
      <header className="yomi-library-header">
        <div>
          <h1>{t("library")}</h1>
          <p className="sr-only">{isOfflineMode && activeCategoryId === "smart:on_server" ? t("library_server_offline") : t(countLabel, { count })}</p>
        </div>
        {!isSelectMode && search}
        {!isSelectMode && <DeskButton/>}
        <Link className="yomi-button yomi-button-primary" to="/browse/sources" aria-label={t("add_books")}><Plus aria-hidden="true" /><span>{t("add_books")}</span></Link>
      </header>
      {!isSelectMode && !String(activeCategoryId).startsWith("smart:") && !searchQuery && !metadataActive && !activeFilterCount && !experience.incognito && <ContinueReading copies={cachedChapters} key={shelfKey} compact={compact} toggle={() => setView({ compact: !compact })} offline={isOfflineMode} cachedChapterIds={cachedChapterIds} books={downloadedFallback ? mangas : libData?.mangas.nodes ?? []} />}
      <LibraryFilters filterTrigger={filterTrigger}
        search={search} count={count}
        bookDetails={<LibraryMetadataFilters value={metadata} books={libData?.mangas.nodes} onChange={changeMetadata} offline={isOfflineMode} />}
        detailFilters={detailFilters}
        onClearDetails={clearDetails}
        onPickBook={() => {
          const choice = displayMangas[Math.floor(Math.random() * displayMangas.length)];
          if (choice) navigate("/manga/" + choice.id, { state: { bookList: location.pathname } });
        }}
        filterChoices={filterChoices}
        onFilterChoicesChange={changeFilters}
        perCategorySort={experience.perCategorySort}
        onPerCategorySortChange={(enabled) => updateExperience({ perCategorySort: enabled })}
        filtered={!!searchQuery.trim() || metadataActive || activeFilterCount > 0}
        serverAvailable={!isOfflineMode}
        downloadCounts={{ ...downloadCounts, ...groups.counts }}
        rules={downloadedFallback ? [] : (rules??[]).map(({id,name})=>({id,name,group:t("smart_title")}))}
        labels={persist && !downloadedFallback?()=>showLabels(workspace.token):undefined}
        editRules={ruleOwner && !downloadedFallback ? ()=>setEditor(ruleOwner) : undefined}
        groupViews={groups.views}
        grouping={grouping}
        onGroupChange={grouping => setView({ grouping, activeCategoryId: null })}
        canScope={canScope}
        shuffle={() => setView({ shuffleSeed: shuffleSeed + 1 })}
        categories={categories}
        activeCategoryId={activeCategoryId}
        onCategorySelect={selectShelf}
        onManageCategories={() => isOfflineMode ? notify(t("lib_edit"), "info") : setIsCategoryDialogOpen(true)}
        isSelectMode={isSelectMode}
        selectedCount={visibleSelection.length}
        hiddenSelectionCount={selectedMangaIds.size - visibleSelection.length}
        allVisibleSelected={allVisible}
        hasVisibleBooks={visibleIds.length > 0 && batch?.owner!==shelfKey}
        onInvert={invertVisible}
        onSelectAll={toggleVisible}
        onCancelSelect={handleClearSelection}
        onStartSelect={() => setIsSelectMode(true)}
        viewMode={libraryViewMode}
        sortMode={sortMode}
        sortDescending={sortDescending}
        onViewModeChange={setLibraryViewMode}
        onSortModeChange={changeSortMode}
        onSortDirectionChange={changeSortDirection}
      />


      {!isSelectMode && (activeFilterCount > 0 || metadataActive) &&
        <div className="room-filter-list" role="group" aria-label={t("lib_active")}>
          {libraryFilterChoices(t).map(([field, label, include, exclude]) => {
            const choice = filterChoices[field];
            if (choice === "any") return null;
            const text = field === "unread" ? choice === "include" ? include : exclude
              : choice === "include" ? label : t("lib_exclude",{name:label});
            return filterButton(field, text, () => changeFilters({ ...filterChoices, [field]: "any" }));
          })}
          {Object.entries(metadata).map(([field, value]) => {
            if (!value.trim()) return null;
            const text = field === "source"
              ? libData?.mangas.nodes.find(book => String(book.sourceId) === value)?.source?.name ?? value
              : value;
            return filterButton(field, t(({creator:"lib_creator",source:"lib_source",genre:"lib_genre",tracking:"lib_tracking"} as const)[field as keyof typeof metadata]) + " · " + text, () => changeMetadata({ [field]: "" }));
          })}
          {count > 0 && activeFilterCount + detailFilters > 1 &&
            <button className="yomi-text-link" onClick={() => {
              focusFilters();
              if (activeFilterCount) changeFilters({ ...EMPTY_LIBRARY_FILTERS });
              if (metadataActive) clearDetails();
            }}>{t("lib_reset")}</button>}
        </div>}

      {/* Main Grid Area */}
      <SpiritVisit entry={activeCategoryId} shelf={activeCategoryId!==null && !searchQuery && !metadataActive && !activeFilterCount}><div ref={list} className="flex-1 overflow-visible">
        {isOfflineMode && (
          <div className="yomi-saved-library-notice">
            <span>{t(downloadedFallback ? "library_showing_device" : "library_saved_offline")}</span>
            <button
              onClick={async () => {
                await testConnection();
              }}
              className="yomi-text-link"
            >
              {t("lib_reconnect")}
            </button>
          </div>
        )}
        {activeRule?.gaps && facts && <p className="yomi-saved-library-notice">{t("smart_checked",{count:facts.checked,total:allBooks.length})}</p>}
        {checking ? scanError ? <button className={secondaryButton} onClick={retryScan}>{t("wait_chapters_failed")} · {t("retry")}</button>
          : <Waiting message="wait_books" shape="shelf"/> :
          String(activeCategoryId).startsWith(rulePrefix) && raw===undefined && ruleOwner ? <Waiting message="wait_library" shape="shelf"/> :
          String(activeCategoryId).startsWith(rulePrefix) && (!activeRule || downloadedFallback) ?
          <button className="yomi-button yomi-button-secondary" onClick={clearLibraryFilters}>{t("clear_filters")}</button>
        : needsBookmarks && isOfflineMode ? (
          <div className="yomi-route-empty">
            <h2>{t("lib_marks")}</h2>
            <button className={secondaryButton} onClick={() => changeFilters({ ...filterChoices, bookmarked: "any" })}>{t("lib_unmark")}</button>
          </div>
        ) : isOfflineMode && filterChoices.completed !== "any" ? <div className="yomi-route-empty"><h2>{t("lib_pub")}</h2><button className={secondaryButton} onClick={() => changeFilters({ ...filterChoices, completed: "any" })}>{t("lib_unpub")}</button></div> : needsBookmarks && bookmarks.isError ? <div className="yomi-route-empty"><h2>{t("lib_mark_failed")}</h2><p>{t("lib_kept")}</p><button className={secondaryButton} onClick={() => void bookmarks.refetch()}>{t("lib_retry")}</button></div> : isLoading || needsBookmarks && bookmarks.isPending ? (
          !isLoading ? <Waiting message="wait_refresh" shape="shelf"/> :
          <div className="yomi-launch yomi-library-loading" role="status" aria-label={t("wait_library")}>
            <img src="yomikura-logo.png" alt="" />
          </div>
        ) : (
          libraryViewMode === "grid" ? <LibraryGrid mangas={displayMangas} reading={cardReading} offlineChapterIds={isOfflineMode ? cachedChapterIds : undefined} filtered={!!filtersApplied} onClearFilters={clearLibraryFilters} serverBaseUrl={serverBaseUrl} isSelectMode={isSelectMode} selectedMangaIds={selectedMangaIds} onToggleSelectManga={handleToggleSelectManga} /> : <LibraryList mangas={displayMangas} filtered={!!filtersApplied} onClearFilters={clearLibraryFilters} serverBaseUrl={serverBaseUrl} isSelectMode={isSelectMode} selectedMangaIds={selectedMangaIds} onToggleSelectManga={handleToggleSelectManga} />
        )}
      </div></SpiritVisit>

      {/* Floating Batch Actions Bar */}
      {batch?.owner===shelfKey && <BatchStatus message={batch.queue?"wait_queuing":"wait_books"} done={batch.done} total={batch.total}/>}
      {isSelectMode && (
        <div className="shelf-bulk">
          <div className="shelf-bulk-actions">
            <ThemedSelect className="yomi-field" aria-label={t("lib_per")} value={downloadLimit} onValueChange={setDownloadLimit}>
              <option value="0">{t("lib_every")}</option><option value="1">{t("sample_next")}</option>
              <option value="3">{t("turn_unread",{count:3})}</option><option value="5">{t("turn_unread",{count:5})}</option>
              <option value="10">{t("turn_unread",{count:10})}</option>
            </ThemedSelect>
            <button
              onClick={()=>void runBatch(true,bulkDownloadSelected)}
              disabled={batch?.owner===shelfKey || isOfflineMode || !visibleSelection.length}
              className={secondaryButton}
            >
              {t("chapter_download_action")}
            </button>
            <button
              onClick={openBulkCategories}
              disabled={!visibleSelection.length}
              className={secondaryButton}
            >
              {t("lib_categories")}
            </button>
            <button
              onClick={() => void runBatch(false,advance=>bulkMarkReadStatus(true,advance))}
              disabled={batch?.owner===shelfKey || !visibleSelection.length}
              className={secondaryButton}
            >
              {t("mark_read")}
            </button>
            <button
              onClick={() => void runBatch(false,advance=>bulkMarkReadStatus(false,advance))}
              disabled={batch?.owner===shelfKey || !visibleSelection.length}
              className={secondaryButton}
            >
              {t("mark_unread")}
            </button>
          </div>
        </div>
      )}

      {persist && labelOwner===workspace.token && !downloadedFallback &&
        <Suspense fallback={<Opening close={()=>showLabels(undefined)}/>}>
          <LabelIndex owner={shelfKey} books={allBooks} close={()=>showLabels(undefined)}/>
        </Suspense>}
      {/* Categories management dialog */}
      {editor && editor === ruleOwner && backend && (raw===undefined ? <Opening close={()=>setEditor("")}/> : <Suspense fallback={<Opening close={()=>setEditor("")}/>}>
        <SmartShelves facts={facts} inspect={setInspectGaps} error={scanError} retry={retryScan} key={editor} owner={editor} raw={raw} update={update} refresh={refresh} active={activeCategoryId}
          current={()=>isSelectedLibrary(backend) && !useSettingsStore.getState().experience.incognito &&
            activeProfileId===useSettingsStore.getState().activeProfileId}
          books={allBooks} copies={localDownloadCounts} close={()=>setEditor("")} select={selectShelf}/>
      </Suspense>)}
      {isCategoryDialogOpen && <Suspense fallback={<Opening close={()=>setIsCategoryDialogOpen(false)}/>}><CategoryDialog
        isOpen
        onClose={() => setIsCategoryDialogOpen(false)}
        categories={categories}
      /></Suspense>}

      {/* Bulk category modal */}
      {bulkCategories && isSelectedLibrary(bulkCategories.backend) && <Suspense fallback={<Opening close={()=>setBulkCategories(null)}/>}><BulkCategoryModal
        {...bulkCategories}
        onClose={applied => {
          setBulkCategories(null);
          if (applied) handleClearSelection();
        }}
      /></Suspense>}
    </div>
  );
}

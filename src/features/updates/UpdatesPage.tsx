import { useJournalCopy } from "../../locales/journal/useJournalCopy";
import {EmptySpirit, SpiritVisit} from "../../components/spirit/EmptySpirit";
import { InvertSelection } from "../../components/ui/InvertSelection";
import { BatchStatus, Waiting } from "../../components/ui/Waiting";
import { TransferGlyph } from "../../components/ui/TransferGlyph";
import { defaults, discoveryId, readLocal, seenReleases, storeLocal, useLocalValue, useUpdateScope, type Scope } from "./updateScope";
import { isMetadataSnapshot } from "../../api/suwayomi/libraryMetadata";
import { useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { SettingsLink } from "../../components/SettingsLink";
import { LibraryRefresh } from "../../components/library/RefreshActions";
import { useBookListView } from "../../app/BookNavigation";
import { lazy, Suspense, useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, CalendarDays, Search, Clock3, RefreshCw, Menu, BookOpen, Download, CheckCheck, SquareCheck, SlidersHorizontal, ChevronDown, type LucideIcon } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import { ChapterOrderBy, DownloadState, SortOrder } from "../../api/graphql/generated/graphql";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { invalidateChapterState } from "../../api/suwayomi/chapterState";
import { getErrorMessage } from "../../api/suwayomi/errors";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isDemoCacheRecord, normalizeCacheServerUrl } from "../../api/suwayomi/offlineCache";
import { getProgressHeads } from "../../api/suwayomi/progressStorage";
import { readProgressHistory, writeChapterProgress } from "../../api/suwayomi/progressSync";
import { LibraryUpdateButton } from "../../components/library/LibraryUpdateButton";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { useTranslation } from "../../hooks/useTranslation";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { rangeKey, useRangeSelection } from "../../hooks/useRangeSelection";
import { canSaveBrowserChapters, useDownloadStore } from "../../stores/useDownloadStore";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { mergeReadingHistory } from "../history/historyModel";
import { chapterProgressLabel } from "../manga/chapterProgressLabel";
import { isLibraryDiscovery, nextUpdatePage, updateDayBoundaries, updateGroup, updateGroups, updateTimestamp, type UpdateCursor, type UpdateDateMode } from "./updateFeed";
import { UpdatesBookCard, UpdateTime, type UpdateRow } from "./UpdatesBookCard";
import "./updatesPage.css";

const UpdateReport = lazy(()=>import("./UpdateReport"));
class UpdateIdentityError extends Error {}
async function verifyFeed(backend:ProgressBackend) {
  if (backend.isDemo || !backend.libraryId) return;
  try { await assertLibrarySession(backend.serverBaseUrl,backend.libraryId); }
  catch { throw new UpdateIdentityError("Reconnect to verify this library before viewing updates."); }
}

type ReadingFilter = "all" | "unread" | "read";
type DownloadFilter = "all" | "device" | "server" | "none";
type ChapterAction = "read" | "unread" | "bookmark" | "device" | "server";
const updateGroupLabels = { Today: "today", Yesterday: "yesterday", "Last 7 days": "last_seven_days", Older: "older", "Unknown date": "unknown_date" } as const;

function useUpdateClock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      const time = Date.now();
      const days = updateDayBoundaries(new Date(time));
      setNow(time);
      clearTimeout(timer);
      timer = setTimeout(refresh, Math.min(60_000, days.next - time));
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { clearTimeout(timer); window.removeEventListener("focus", refresh); };
  }, []);
  return now;
}

export default function UpdatesPage() {
  const { t } = useTranslation();
  const backend = useProgressBackend();
  const profile=useSettingsStore(s=>s.activeProfileId);
  const revision=useDesktopAuthRevision();
  if (!backend) return <SettingsLink to="/settings/connection">{t("connection_settings")}</SettingsLink>;
  return <UpdateFeed key={JSON.stringify([profile,revision,backend.key,backend.libraryId])} backend={backend} />;
}

function UpdateFeed({ backend }: { backend: ProgressBackend }) {
  const { t, language } = useTranslation();
  const {copy, message} = useJournalCopy();
  const filterButton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLFieldSetElement>(null);
  const enterFilters = useRef(false);
  const scope=useUpdateScope(backend);
  const mounted=useRef(false);
  useLayoutEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  const current=()=>mounted.current && scope.current();
  const privacy=useSettingsStore(s=>s.experience.incognito || s.experience.privacyCurtain);
  const [openFilters,setOpenFilters]=useState(false);
  useLayoutEffect(()=>{
    if (openFilters && enterFilters.current) {
      enterFilters.current=false;
      panel.current?.focus();
    }
  },[openFilters]);
  const [seenNotice, setSeenNotice] = useState("");
  useEffect(() => {
    if (!seenNotice) return;
    const timer = window.setTimeout(() => setSeenNotice(""), 2200);
    return () => window.clearTimeout(timer);
  }, [seenNotice]);
  const [temporary,setTemporary]=useState<Scope>();
  useEffect(()=>setTemporary(undefined),[privacy]);
  const rules=temporary ?? scope.scope;
  const seenKey=scope.owner && !privacy && scope.raw!=="unavailable" ? "yomi-updates-seen:"+scope.owner : "";
  const seenRaw=useLocalValue(seenKey);
  const seen=useMemo(()=>seenReleases(seenRaw),[seenRaw]);
  const [{ mode, reading, download, marked, search, expanded, unseenOnly }, setView] = useBookListView<{
    expanded: number[]; unseenOnly:boolean; marked: boolean; search: string; mode: UpdateDateMode; reading: ReadingFilter; download: DownloadFilter;
  }>({ expanded: [], unseenOnly:false, marked: false, search: "", mode: "discovered", reading: "all", download: "all" },JSON.stringify([scope.owner,scope.profile,scope.auth,backend.key]));
  const [selecting, setSelecting] = useState(false);
  const [batch, report] = useState<{done:number;total:number}>();
  const busy=!!batch;
  const connected = useSettingsStore((state) => state.connectionStatus === "connected");
  const { cachedChapters, activeDownloads, loadCachedChapters, downloadChapter, saveChapterToDevice } = useDownloadStore();
  const downloadRequests = useRef(new Set<number>());
  const [requesting, setRequesting] = useState<ReadonlySet<number>>(() => new Set());
  const { notify,confirm } = useFeedback();
  const queryClient = useQueryClient();
  const now = useUpdateClock();
  const days = useMemo(() => updateDayBoundaries(new Date(now)), [now]);
  const storesOnDevice = backend.isDemo || isTauri();
  const canSaveOnDevice = storesOnDevice || !!backend.libraryId && canSaveBrowserChapters();
  const canAct = backend.isDemo || !!backend.libraryId && connected;
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`,
    { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);

  useEffect(() => { void loadCachedChapters(); }, [backend, loadCachedChapters]);
  const local = useQuery({
    queryKey: ["progress-local", backend.key, backend.libraryId],
    queryFn: () => getProgressHeads(backend), retry: false,
  });
  const history = useQuery({
    queryKey: ["history", "local", backend.serverBaseUrl, backend.isDemo, backend.libraryId],
    queryFn: () => readProgressHistory(backend), retry: false,
  });
  const queueKey = useMemo(() => ["downloads", backend.key, backend.libraryId], [backend]);
  const serverDownloads = useQuery({
    queryKey: queueKey,
    queryFn: ({ signal }) => sdk.GetDownloadStatus(undefined, undefined, signal),
    enabled: canAct && !backend.isDemo,
    refetchInterval: (query) => query.state.data?.downloadStatus?.queue?.some(({ state }) =>
      state === DownloadState.Queued || state === DownloadState.Downloading) ? 3000 : 15000,
    retry: false,
  });
  const serverQueue = useMemo(() => {
    return new Map((serverDownloads.data?.downloadStatus?.queue ?? []).map((item) => [Number(item.chapter.id), item]));
  }, [serverDownloads.data]);
  const previousQueue = useRef(serverQueue);
  useEffect(() => {
    const previous = previousQueue.current;
    previousQueue.current = serverQueue;
    // A job can disappear when it finishes. Refresh catalog flags before showing a check mark.
    if ([...previous].some(([id, item]) => item.state !== DownloadState.Finished &&
      (!serverQueue.has(id) || serverQueue.get(id)?.state === DownloadState.Finished))) {
      void queryClient.invalidateQueries({ queryKey: ["updates", backend.key, backend.libraryId] });
    }
  }, [backend, serverQueue, queryClient]);

  const collections=useQuery({
    queryKey:["categories",backend.serverBaseUrl,backend.isDemo,backend.libraryId,scope.profile,scope.auth,"updates"],
    queryFn:({signal})=>sdk.GetCategories(undefined,undefined,signal),
    enabled:(openFilters || !!rules.include.length || !!rules.exclude.length) && (backend.isDemo || connected), retry:false,
  });
  const feed = useInfiniteQuery({
    queryKey: ["updates", backend.key, backend.libraryId, mode, scope.profile, scope.auth],
    initialPageParam: { after: undefined, seen: [] } as UpdateCursor,
    queryFn: async ({ pageParam, signal }) => {
      await verifyFeed(backend);
      signal.throwIfAborted();
      const by = mode === "discovered" ? ChapterOrderBy.FetchedAt : ChapterOrderBy.UploadDate;
      const connection = (await sdk.GetUpdates({ filter: { inLibrary: { equalTo: true } },
        order: [{ by, byType: SortOrder.Desc }, { by: ChapterOrderBy.Id, byType: SortOrder.Desc }],
        first: 100, after: pageParam.after, includeResume: true }, undefined, signal)).chapters;
      await verifyFeed(backend);
      signal.throwIfAborted();
      return { ...connection, next: nextUpdatePage(connection.pageInfo, pageParam) };
    },
    getNextPageParam: (last) => last.next,
  });

  const rows = useMemo(() => {
    const heads = new Map(local.data?.map((head) => [head.chapter.chapterId, head]));
    const device = new Map(cachedChapters.filter((chapter) => chapter.libraryId === backend.libraryId &&
      isDemoCacheRecord(chapter) === backend.isDemo && normalizeCacheServerUrl(chapter.serverBaseUrl) === backend.serverBaseUrl)
      .map((chapter) => [chapter.id, chapter]));
    const nodes = new Map(feed.data?.pages.flatMap((page) => page.nodes.map((node) => [node.id, node] as const)));
    return [...nodes.values()].map((item) => {
      const saved = heads.get(item.id), cached = device.get(item.id);
      const pending = saved && (backend.isDemo || saved.sequence > saved.acknowledgedSequence) &&
        saved.chapter.mangaId === item.mangaId && saved.chapter.mangaTitle === item.manga.title &&
        saved.chapter.chapterName === item.name && saved.chapter.chapterNumber === item.chapterNumber ? saved : undefined;
      const chapter = { ...item,
        isBookmarked: pending?.patch.isBookmarked !== undefined && (backend.isDemo || pending.dirtyFields.includes("isBookmarked")) ? pending.patch.isBookmarked : item.isBookmarked,
        isRead: pending && (backend.isDemo || pending.dirtyFields.includes("isRead")) ? pending.patch.isRead : item.isRead,
        lastPageRead: pending && (backend.isDemo || pending.dirtyFields.includes("lastPageRead")) ? pending.patch.lastPageRead : item.lastPageRead,
      };
      const onDevice = !!cached && cached.mangaId === item.mangaId && cached.name === item.name && cached.mangaTitle === item.manga.title;
      return { chapter, onDevice, time: updateTimestamp(item, mode) };
    });
  }, [local.data, cachedChapters, feed.data, backend, mode]);

  const resumeByBook = useMemo(() => {
    const books = new Map(rows.map(({ chapter }) => [chapter.manga.id, chapter.manga]));
    const remote = [...books.values()].flatMap((manga) => manga.lastReadChapter
      ? [{ ...manga.lastReadChapter, mangaId: manga.id, manga }] : []);
    const saved = (history.data ?? []).filter((event) => books.get(event.mangaId)?.title === event.mangaTitle);
    return new Map(mergeReadingHistory(remote, saved, backend.isDemo).map((item) => [item.mangaId, item]));
  }, [rows, history.data, backend.isDemo]);

  const discovered = rows.filter(({ chapter }) => mode === "published" || isLibraryDiscovery(chapter));
  const query = search.trim().toLowerCase();
  const scoped = !!(rules.include.length || rules.exclude.length || rules.respectGroups && Object.keys(scope.policies).length);
  const identityFailed=feed.error instanceof UpdateIdentityError;
  const staleRules=!temporary && !scope.valid || [...rules.include,...rules.exclude].some(id=>id!==0 &&
    (!collections.data || collections.isError || isMetadataSnapshot(collections.data) || !collections.data.categories.nodes.some(c=>c.id===id)));
  const seenFilter=!!seenKey && mode==="discovered" && unseenOnly;
  const filtered = scoped || seenFilter || !!query || marked || reading !== "all" || download !== "all";
  const books = new Map<number, UpdateRow[]>();
  for (const row of discovered) {
    const { chapter, onDevice } = row;
    if (identityFailed || staleRules || !scope.allows(chapter, rules) || seenFilter && seen.has(discoveryId(chapter))) continue;
    if (marked && !chapter.isBookmarked) continue;
    if (query && !chapter.manga.title.toLowerCase().includes(query)) continue;
    if (reading !== "all" && chapter.isRead !== (reading === "read")) continue;
    if (download !== "all" && !(download === "device" ? onDevice : download === "server" ? chapter.isDownloaded : !onDevice && !chapter.isDownloaded)) continue;
    const book = books.get(chapter.mangaId);
    if (book) book.push(row);
    else books.set(chapter.mangaId, [row]);
  }
  const groups = new Map<string, UpdateRow[][]>();
  for (const book of books.values()) {
    const group = updateGroup(book[0].time, days);
    const entries = groups.get(group);
    if (entries) entries.push(book);
    else groups.set(group, [book]);
  }
  const visible = updateGroups.flatMap((group) => groups.get(group) ?? []).flat();
  const fresh=visible.filter(({chapter})=>!seen.has(discoveryId(chapter)));
  const updateRules=(next:Scope)=>{
    selection.clear();
    if (!scope.key || privacy || scope.raw==="unavailable") {setTemporary(next);return;}
    try { storeLocal(scope.key,next); setTemporary(undefined); }
    catch {notify(copy.filterFailed,"error");}
  };
  const markSeen=async()=>{
    const save=async()=>{
      if(!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
      const state=useSettingsStore.getState();
      if(!current() || !seenKey || state.experience.incognito || state.experience.privacyCurtain ||
         !state.hasHydrated || (!backend.isDemo && state.connectionStatus!=="connected")) return;
      if(!mounted.current || !scope.valid)return;
      const stored=readLocal(seenKey);
      if(stored==="unavailable") throw Error();
      const merged=seenReleases(stored);
      for(const {chapter} of [...fresh].reverse())merged.add(discoveryId(chapter));
      storeLocal(seenKey,[...merged].slice(-5000));
      setSeenNotice(t(filtered || feed.hasNextPage ? "feed_marked" : "feed_caught_up"));
    };
    try { if(navigator.locks) await navigator.locks.request(seenKey,save); else await save(); }
    catch {notify(copy.seenFailed,"error");}
  };
  // Walk past fully hidden pages without silently draining an entire catalogue.
  const autoPages=useRef(0);
  useEffect(()=>{autoPages.current=0;},[scope.raw,temporary,mode,seenFilter]);
  useEffect(()=>{
    if (!staleRules && (scoped || seenFilter) && !visible.length && feed.hasNextPage && !feed.isError && !feed.isFetching &&
        !busy && autoPages.current<4) { autoPages.current++; void feed.fetchNextPage(); }
  },[scoped,staleRules,seenFilter,visible.length,feed.hasNextPage,feed.isError,feed.isFetching,busy,feed.fetchNextPage,scope.raw,temporary]);
  const selection = useRangeSelection(visible.map(({ chapter }) => chapter.id), JSON.stringify([mode, reading, download, marked, query, rules, seenFilter]));
  const selected = visible.filter(({ chapter }) => selection.selected.has(chapter.id));
  const deviceTargets = selected.filter(({ chapter,onDevice }) => !onDevice && (!activeDownloads[chapter.id] || activeDownloads[chapter.id].status==="error"));
  const serverTargets = selected.filter(({ chapter }) => !chapter.isDownloaded && !serverQueue.has(chapter.id));
  const hidden = selection.selected.size - selected.length;

  const apply = async (action: ChapterAction) => {
    const targets = action === "device" ? deviceTargets : action === "server" ? serverTargets : selected;
    if (busy || !canAct || !targets.length) return;
    report({done:0,total:targets.length});
    const applied: number[] = [];
    let awaitingSync = 0;
    let failure = "";
    try {
      if (!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
      for (const { chapter } of targets) {
        if (!current()) throw new Error("The selected library changed.");
        try {
          if (action === "server") await downloadChapter(chapter.id, chapter.manga.title, backend);
          else if (action === "device") await saveChapterToDevice(chapter.id, chapter.manga.title, backend);
          else {
            const patch = action === "bookmark" ? { isBookmarked: true }
              : action === "read" ? { isRead: true } : { isRead: false, lastPageRead: 0 };
            if (!(await writeChapterProgress(backend, chapter.id, patch)).acknowledged) awaitingSync++;
          }
          applied.push(chapter.id);
        } catch (error) { failure ||= getErrorMessage(error, t); }
        report(current=>current && {...current,done:current.done+1});
      }
    } catch (error) {
      failure ||= getErrorMessage(error, t);
    } finally {
      selection.remove(applied);
      if (action === "server") await queryClient.invalidateQueries({ queryKey: ["downloads"] });
      await invalidateChapterState(queryClient);
      report(undefined);
    }
    if(!current())return;
    if (failure) notify(message("batch",{done:applied.length,count:targets.length})+" "+failure, "error");
    else if (awaitingSync) notify(message("pending",{count:awaitingSync}), "info");
    else notify(action === "device" || action === "server" ? t(action === "device" ? "chap_queued_device" : "chap_queued_server",{count:applied.length})
      : message("applied",{count:applied.length}), "success");
  };

  const downloadOne = async (chapter: UpdateRow["chapter"], onDevice: boolean) => {
    if (busy || !canAct || !current() || downloadRequests.current.has(chapter.id)) return;
    downloadRequests.current.add(chapter.id);
    setRequesting(new Set(downloadRequests.current));
    try {
      if (!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
      if (!current()) throw new Error("The selected library changed.");
      const failedJob=serverQueue.get(chapter.id);
      if(!onDevice && failedJob?.state===DownloadState.Error) {
        if(!await confirm({title:t("action_retry"),detail:t("dq_retry_info"),confirmLabel:t("dq_retry_yes")}))return;
        if(!current())return;
        const {downloadStatus}=await sdk.GetDownloadStatus();
        const row=downloadStatus.queue.find(item=>item.chapter.id===chapter.id);
        if(!current() || row?.state!==DownloadState.Error || row.tries!==failedJob.tries ||
            row.manga.id!==chapter.mangaId || row.chapter.name!==chapter.name || row.manga.title!==chapter.manga.title)
          throw Error(t("dq_change"));
      }
      const enqueue = onDevice ? saveChapterToDevice : downloadChapter;
      await enqueue(chapter.id, chapter.manga.title, backend);
      if (!onDevice) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queueKey }),
          queryClient.invalidateQueries({ queryKey: ["updates", backend.key, backend.libraryId] }),
        ]);
      }
    } catch (error) {
      notify(getErrorMessage(error, t), "error");
    } finally {
      downloadRequests.current.delete(chapter.id);
      setRequesting(new Set(downloadRequests.current));
    }
  };

  const renderChapter = ({ chapter, onDevice, time }: UpdateRow) => {
    const progress = chapterProgressLabel(chapter, t);
    const job = activeDownloads[chapter.id];
    const deviceState = job?.mangaTitle === chapter.manga.title && (!job.chapterName || job.chapterName === chapter.name)
      ? job.status : undefined;
    const queuedJob = serverQueue.get(chapter.id);
    const serverState = queuedJob && Number(queuedJob.manga?.id) === chapter.mangaId && queuedJob.chapter.name === chapter.name
      ? queuedJob.state : undefined;
    const downloading = deviceState === "downloading" || serverState === DownloadState.Downloading;
    const pending = requesting.has(chapter.id);
    const queued = deviceState === "queued" || serverState === DownloadState.Queued;
    const onDeviceTarget = storesOnDevice || (deviceState === "error" && canSaveOnDevice);
    const failed = onDeviceTarget ? deviceState === "error" : serverState === DownloadState.Error;
    const saved = onDevice || chapter.isDownloaded;
    const actionLabel = t(failed ? "chapter_retry_download" : "update_download_chapter", { chapter: chapter.name });
    const status = saved
      ? t(onDevice && chapter.isDownloaded ? "update_download_both" : onDevice ? "chapter_saved_on_device" : "chapter_downloaded_on_server")
      : t(downloading ? "update_download_active" : "update_download_queued");
    const liveJob = !saved && (deviceState === "downloading" || deviceState === "queued" && !downloading) ? job : undefined;

    return <div key={chapter.id} className="yomi-update-chapter" data-read={chapter.isRead || undefined}
      role="group" aria-label={chapter.name}>
      <div className="yomi-update-chapter-copy">
        {selecting ? <span className="block">{chapter.name}</span>
          : <Link to={`/reader/${chapter.id}`} aria-label={t("read_chapter", { chapter: chapter.name })}>{chapter.name}</Link>}
        {chapter.scanlator && <small className="text-slate-400">{chapter.scanlator}</small>}
        {!!seenKey && mode==="discovered" && seen.has(discoveryId(chapter)) && <small> · {copy.seen}</small>}
        {(progress || onDevice || chapter.isDownloaded || chapter.isBookmarked) && <div className="yomi-update-chapter-meta">
          {chapter.isBookmarked && <span>{t("chapter_bookmarked")}</span>}
          {progress && <span>{progress}</span>}{onDevice && <span>{t("on_device")}</span>}{chapter.isDownloaded && <span>{t("on_server")}</span>}
        </div>}
      </div>
      <div className="yomi-update-chapter-actions">
        <UpdateTime time={time} now={now} />
        {selecting
          ? <input type="checkbox" checked={selection.selected.has(chapter.id)} disabled={busy} className="h-5 w-5 accent-yomi-jade"
            aria-label={message("select",{chapter:chapter.name,book:chapter.manga.title})}
            onClick={(event) => selection.toggle(chapter.id, event.shiftKey)}
            onChange={() => undefined}
            onKeyDown={(event) => { if (rangeKey(event)) selection.toggle(chapter.id, true); }} />
          : deviceState && job.userPaused ? <Link className="yomi-text-link flex items-center gap-1" to="/downloads"><TransferGlyph job={job} />{t("transfer_paused")}</Link> : saved || downloading || queued
            ? <span className="yomi-update-download" data-saved={saved || undefined} role="img" aria-label={liveJob?.waitingForNetwork ? t("transfer_wait") : status} data-tooltip="">
              <TransferGlyph job={liveJob} phase={liveJob ? undefined : saved ? "saved" : downloading ? "active" : "queued"}
                fraction={serverState === DownloadState.Downloading ? queuedJob?.progress : undefined} />
            </span>
            : <button type="button" className="yomi-icon-button yomi-update-download" aria-label={actionLabel}
              data-tooltip={!canAct ? t("update_download_reconnect") : failed ? actionLabel : t(onDeviceTarget ? "save_on_device" : "download_on_server")}
              disabled={busy || !canAct} aria-busy={pending} aria-disabled={busy || !canAct || pending} onClick={() => void downloadOne(chapter, onDeviceTarget)}><TransferGlyph phase={pending ? "queued" : failed ? "failed" : "ready"} /></button>}
      </div>
    </div>;
  };

  const hiddenScope = [
    mode === "published" && t("publication_date"),
    reading === "read" && t("read_status"),
    download === "server" && t("on_server"),
    download === "none" && t("not_downloaded"),
    rules.respectGroups && t("chapter_filter_scanlator"),
  ].filter(Boolean).join(" · ");
  const feedFilter = (Icon: LucideIcon, label: string, pressed: boolean, change: () => void) =>
    <button disabled={busy} aria-pressed={pressed} onClick={change}>
      <Icon size={16} aria-hidden="true" />{label}
    </button>;
  const bulkAction = (action: ChapterAction, label: string, count = selected.length) =>
    <button type="button" className="yomi-button yomi-button-secondary" disabled={!canAct || busy || !count}
      onClick={() => void apply(action)}>{action === "bookmark" && <Bookmark aria-hidden="true" />}{label}</button>;
  const refresh = <button aria-label={t("feed_refresh")} data-tooltip="" className="yomi-icon-button"
    disabled={busy || feed.isFetching} onClick={() => void feed.refetch()}>
    <RefreshCw aria-hidden="true" className={feed.isFetching ? "animate-spin" : ""} />
  </button>;
  const unseen = <input type="checkbox" role="switch" disabled={busy}
    checked={unseenOnly} onChange={event => setView({unseenOnly:event.target.checked})} />;
  const selectionButton = (visible.length > 0 || selecting) && <button type="button" className="yomi-button yomi-button-secondary" disabled={busy}
        onClick={() => { selection.clear(); setSelecting(!selecting); }}><SquareCheck aria-hidden="true" />{t(selecting ? "done_selecting" : "select_chapters")}</button>;
  const filterSelect = (label: string, value: string, change: (value: string) => void, choices: Record<string, string>) =>
    <ThemedSelect aria-label={label} disabled={busy} value={value} onValueChange={change}>
      {Object.entries(choices).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </ThemedSelect>;
  const viewControls = <>
    {filterSelect(t("update_date"), mode, value => { selection.clear(); setView({ mode: value as UpdateDateMode }); },
      { discovered: t("discovery_date"), published: t("publication_date") })}
    {filterSelect(t("reading_status"), reading, value => setView({ reading: value as ReadingFilter }),
      { all: t("any_reading_status"), unread: t("unread"), read: t("read_status") })}
    {filterSelect(t("download_status"), download, value => setView({ download: value as DownloadFilter }),
      { all: t("any_download_status"), device: t("on_device"), server: t("on_server"), none: t("not_downloaded") })}
  </>;

  return <div className="yomi-workspace yomi-updates">
    <header className="yomi-workspace-head">
      <h1>{t("updates")}</h1>
      {!selecting && <LibraryRefresh />}
      <div className="yomi-updates-header-actions">
        <Link className="yomi-button yomi-button-secondary" to="/history" aria-label={t("history")} data-tooltip=""><Clock3 aria-hidden="true" /><span>{t("history")}</span></Link>
        <Link className="yomi-button yomi-button-secondary" to="/upcoming" aria-label={t("release_calendar")} data-tooltip=""><CalendarDays aria-hidden="true" /><span>{t("release_calendar")}</span></Link>
        <LibraryUpdateButton showLastCheck primary />
      </div>
    </header>
    <div className="journal-art">
      <span>{language === "en" && mode === "discovered" ? "Library arrivals" : t(mode === "discovered" ? "discovery_date" : "publication_date")}</span>
      <strong>{language === "en" ? <>Fresh <em>chapters.</em></> : t("updates")}</strong>
      <p>{language === "en" && feed.data && !feed.isError
          ? `${visible.filter(row => !row.chapter.isRead).length} unread · ${books.size} ${books.size === 1 ? "title" : "titles"}${feed.hasNextPage ? " shown" : ""}`
          : t(mode === "discovered" ? "updates_discovered_hint" : "updates_published_hint")}</p>
    </div>
    {!selecting && !privacy && !backend.isDemo && backend.libraryId && connected &&
      <Suspense fallback={null}><UpdateReport backend={backend}/></Suspense>}
    <div className="journal-tools">
      <div className="feed-tabs">
        {feedFilter(Menu, language === "en" ? "All" : t("all_chapters"), !marked && reading === "all" && download === "all",
          () => setView({ reading: "all", marked: false, download: "all" }))}
        {feedFilter(BookOpen, t("unread"), reading === "unread",
          () => setView({ reading: reading === "unread" ? "all" : "unread" }))}
        {feedFilter(Bookmark, t("chapter_bookmarked"), marked, () => setView({ marked: !marked }))}
        {feedFilter(Download, language === "en" ? "On device" : t("on_device"), download === "device",
          () => setView({ download: download === "device" ? "all" : "device" }))}
      </div>
      <div className="feed-search">
        <label className="yomi-search"><Search aria-hidden="true" /><input type="search" aria-label={language === "en" ? "Search titles" : t("search_library")} placeholder={language === "en" ? "Search titles…" : t("search") + "…"} disabled={busy} value={search} onChange={event => setView({ search: event.target.value })} /></label>
        {refresh}
      </div>
    </div>
    <div className="feed-actions">
      <div>
        <button ref={filterButton} className="feed-filters" disabled={busy} aria-expanded={openFilters} onClick={()=>setOpenFilters(!openFilters)}>
          <SlidersHorizontal size={16} aria-hidden="true" />
          {t("feed_filters")}{rules.include.length+rules.exclude.length ? " · "+(rules.include.length+rules.exclude.length).toLocaleString(language) : ""}
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        {seenKey && mode==="discovered" && <label className="feed-toggle flex items-center gap-2">
            <span className="yomi-switch">{unseen}<span /></span>
            {t("feed_unseen")}
          </label>}
      </div>
      <div>
        {seenKey && mode==="discovered" && <button className="yomi-button feed-seen"
          disabled={busy || !scope.valid || !fresh.length || feed.isFetching || !canAct || feed.isError}
          onClick={()=>void markSeen()}>
          <CheckCheck aria-hidden="true" /><span aria-live="polite">
            {fresh.length ? t("feed_mark_count",{count:fresh.length}) : seenNotice || t("feed_mark")}
          </span>
        </button>}
        {selectionButton}
      </div>
    </div>
    {!openFilters && hiddenScope && <button className="room-scope" disabled={busy} onClick={() => { enterFilters.current=true; setOpenFilters(true); }}>{hiddenScope}</button>}
    {staleRules && !collections.isFetching && <p className="mb-3 text-sm" role="alert">{copy.reviewFilters}</p>}
    {openFilters && <fieldset ref={panel} tabIndex={-1} aria-label={t("feed_filters")} disabled={busy} onKeyDown={event=>{
      if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode===229) return;
      event.preventDefault(); event.stopPropagation();
      setOpenFilters(false);
      filterButton.current?.focus();
    }} className="yomi-surface room-release-panel mb-5 space-y-3 p-4 text-sm">
      <div className="yomi-updates-filters" role="group" aria-label={t("update_filters")}>{viewControls}</div>
      <p>{scope.key && !privacy && scope.raw!=="unavailable" ? copy.shared : copy.temporary}</p>
      <label className="flex items-center gap-2"><input type="checkbox" checked={rules.respectGroups} onChange={e=>updateRules({...rules,respectGroups:e.target.checked})}/>{copy.groups}</label>
      <div className="flex flex-wrap items-center gap-2">
        {collections.data && !isMetadataSnapshot(collections.data) && !collections.isError &&
          [{id:0,name:copy.without},...collections.data.categories.nodes.filter(c=>c.id!==0)].map(({id,name})=>{
            const included=rules.include.includes(id), excluded=rules.exclude.includes(id);
            return <button key={id} type="button" className="yomi-button yomi-button-secondary" onClick={()=>{
              const include=rules.include.filter(k=>k!==id), exclude=rules.exclude.filter(k=>k!==id);
              if(included) exclude.push(id); else if(!excluded) include.push(id);
              updateRules({...rules,include,exclude});
            }}><bdi>{name}</bdi> · {included?copy.include:excluded?copy.exclude:copy.any}</button>;
          })}
        {(collections.isError || !!collections.data && isMetadataSnapshot(collections.data)) && <p>{copy.reconnect}</p>}
        <button className="yomi-text-link" type="button" onClick={()=>updateRules(defaults)}>{copy.clearFeed}</button>
      </div>
      <p>{copy.help}</p>
    </fieldset>}
    {selecting && <div className="yomi-surface mb-5 flex flex-wrap items-center gap-2 p-3" role="group" aria-label={copy.feedActions}>
      <div className="flex w-full flex-wrap items-center gap-2">
        <p className="me-auto text-sm" role="status">{message("visible",{count:selected.length})}{hidden > 0 && " · "+message("hidden",{count:hidden})}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="yomi-button yomi-button-secondary" disabled={busy || !visible.length} onClick={selection.toggleVisible}>{t(selection.allVisible ? "chapter_deselect_visible" : "chapter_select_visible")}</button>
          <InvertSelection disabled={busy || !visible.length} invert={selection.invertVisible}/>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {bulkAction("read", t("mark_read"))}
        {bulkAction("unread", t("mark_unread"))}
        {bulkAction("bookmark", t("bookmark_chapter"))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {canSaveOnDevice && bulkAction("device", t("save_on_device"), deviceTargets.length)}
        {!storesOnDevice && bulkAction("server", t("download_on_server"), serverTargets.length)}
      </div>
      {batch && <BatchStatus message="wait_chapter_batch" {...batch}/>}
      {!canAct && <p className="text-sm">{copy.offline}</p>}
    </div>}
    {feed.isLoading && <Waiting message="loading_updates" shape="rows"/>}
    {feed.isError && <div role="alert" className="yomi-surface mb-4 p-4 text-sm text-amber-200">
      <p>{getErrorMessage(feed.error, t)}</p>
      <button type="button" className="yomi-button yomi-button-secondary mt-3" onClick={() => void (feed.isFetchNextPageError ? feed.fetchNextPage() : feed.refetch())}>{t("retry_updates")}</button>
    </div>}
    <SpiritVisit entry={mode}>{!feed.isLoading && !feed.isError && !visible.length && <div className="yomi-surface p-6 text-center">
      {!feed.hasNextPage && <EmptySpirit scene={filtered?"search":"quiet"}/>}
      <h2 className="text-lg text-slate-200">{t("no_loaded_chapters")}</h2>
      <p className="mt-2 text-sm text-slate-400">{!filtered
        ? t("no_updates_hint")
        : t("update_filter_hint")}</p>
    </div>}</SpiritVisit>
    <div className="yomi-updates-feed">{updateGroups.map((name) => {
      const entries = groups.get(name);
      if (!entries?.length) return null;
      return <section className="yomi-update-day" key={name} aria-label={t(updateGroupLabels[name])}>
        <h2 className="yomi-section-label">{t(updateGroupLabels[name])}</h2>
        {entries.map(book => {
          const id = book[0].chapter.mangaId;
          const open = expanded.includes(id);
          return <UpdatesBookCard key={id} rows={book} now={now} selecting={selecting} filtered={filtered}
            expanded={open} toggle={() => setView({ expanded: open ? expanded.filter(value => value !== id) : [...expanded, id] })}
            serverBaseUrl={backend.serverBaseUrl} resume={resumeByBook.get(id)} renderChapter={renderChapter} />;
        })}
      </section>;
    })}</div>
    {feed.hasNextPage && <button type="button" className="yomi-button yomi-button-secondary mt-6" disabled={feed.isFetchingNextPage || busy}
      onClick={() => void feed.fetchNextPage()}>{t(feed.isFetchingNextPage ? "loading_older_chapters" : "load_older_chapters")}</button>}
  </div>;
}

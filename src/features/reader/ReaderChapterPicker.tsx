import {reference,type LabelBook,type Reference,type Label} from "../labels/labelStorage";
import {useLabels} from "../labels/useLabels";
import {EditLabel} from "../labels/EditLabel";
import { Waiting } from "../../components/ui/Waiting";
import {isPrimaryClick} from "../../app/BookNavigation";
import {signal as alertSignal} from "../../notifications/signal";
import { TransferGlyph } from "../../components/ui/TransferGlyph";
import { subscribeDesktopAuth } from "../../api/suwayomi/desktopAuth";
import { LIBRARY_SESSION_EVENT } from "../../api/suwayomi/librarySession";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { useChapterGroups } from "../manga/useChapterGroups";
import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Bookmark, ChevronRight, Tag } from "lucide-react";
import { useTranslation } from "../../hooks/useTranslation";
import { chapterSearch, type PolicyChapter } from "../manga/chapterPolicy";

export interface ChapterPickerProps {
  labelBook?: LabelBook;
  visitChapter?:(id:number)=>boolean;
  download?: {backend: ProgressBackend; profile:string; mangaId:number; title:string};
  chapters?: readonly (Pick<PolicyChapter, "isBookmarked" | "isDownloaded" | "sourceOrder" | "name" | "chapterNumber" | "scanlator" | "pageCount" | "lastPageRead"> & { id: number })[];
  activeChapterId: number;
  currentPage: number;
  bookmarks?: Record<number, boolean>;
  offline: boolean;
  pending: boolean;
  failed: boolean;
  onRetry: () => void;
}

export default function ReaderChapterPicker({ visitChapter,labelBook,download, bookmarks, chapters, activeChapterId, currentPage, offline, pending, failed, onRetry, onClose }: ChapterPickerProps & { onClose: () => void }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [markedOnly, setMarkedOnly] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const activeRow = useRef<HTMLButtonElement>(null);
  const transfers = useDownloadStore(state => state.activeDownloads);
  const cached = useDownloadStore(state => state.cachedChapterIds);
  const [saving, setSaving] = useState<number>();
  const [message, setMessage] = useState("");
  const request = useRef<AbortController>();
  const [requested,setRequested] = useState<number[]>([]);
  useLayoutEffect(() => {
    const abort = () => request.current?.abort();
    const unsubscribe = useSettingsStore.subscribe((state, prior) => {
      if (state.activeProfileId !== prior.activeProfileId || state.serverBaseUrl !== prior.serverBaseUrl ||
          state.mockMode !== prior.mockMode || state.connectionStatus !== "connected") abort();
    });
    const auth = subscribeDesktopAuth(abort);
    window.addEventListener(LIBRARY_SESSION_EVENT,abort);
    return () => { unsubscribe(); auth(); window.removeEventListener(LIBRARY_SESSION_EVENT,abort); abort(); };
  }, []);
  const device = isTauri();
  const queue = async (chapter: NonNullable<ChapterPickerProps["chapters"]>[number]) => {
    if (!download || request.current) return;
    const {backend,profile,mangaId,title} = download;
    const controller = new AbortController();
    request.current = controller;
    const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]);
    setSaving(chapter.id);
    setMessage("");
    try {
      const sdk = createGraphqlClient(backend.serverBaseUrl + "/api/graphql", {libraryId:backend.libraryId, signal},"live");
      const {chapter:item} = await sdk.GetRemovalChapter({id:chapter.id});
      if (signal.aborted || !isSelectedLibrary(backend) || profile !== useSettingsStore.getState().activeProfileId ||
          item.id !== chapter.id || item.name !== chapter.name || item.chapterNumber !== chapter.chapterNumber ||
          item.mangaId !== mangaId || item.manga.title !== title || item.sourceOrder !== chapter.sourceOrder ||
          (item.scanlator ?? "") !== (chapter.scanlator ?? "") || (!device && String(item.manga.sourceId) === "0")) throw new Error();
      if (device) {
        if (!useDownloadStore.getState().cachedChapterIds.has(item.id))
          await useDownloadStore.getState().downloadChapter(item.id,title,backend);
      } else if (!item.isDownloaded) {
        const {downloadStatus} = await sdk.GetDownloadStatus();
        signal.throwIfAborted();
        if (!downloadStatus.queue.some(job => job.chapter.id === item.id)) {
          await sdk.EnqueueChapterDownload({input:{id:item.id}});
        }
        alertSignal("watchServer",backend,item.id);
      }
      signal.throwIfAborted();
      if (!isSelectedLibrary(backend) || profile !== useSettingsStore.getState().activeProfileId) return;
      setRequested(ids => [...ids, item.id]);
      setMessage(item.name + " · Check Downloads for progress.");
    } catch {
      if (!controller.signal.aborted) alertSignal("downloadError",backend,undefined,!device);
      if (!controller.signal.aborted) setMessage("Download unconfirmed. Check Downloads before retrying.");
    } finally {
      request.current = undefined;
      setSaving(undefined);
    }
  };
  const {scope,auth,labels,failed:labelError,reload}=useLabels(labelBook?.owner??"",labelBook);
  const [editing,edit]=useState<{scope:string;target:Reference;existing?:Label}>();
  if(editing && editing.scope!==scope)edit(undefined);
  const tags=new Map(labels?.map(row=>[row.key,row]));
  const tagFor=(chapter:NonNullable<typeof chapters>[number])=>{
    return tags.size && labelBook ? tags.get(reference(labelBook,chapter).key) : undefined;
  };
  const normalized = query.trim().toLowerCase();
  const matchesQuery = chapterSearch(normalized);
  const marked = (chapter: PolicyChapter) => bookmarks?.[Number(chapter.id)] ?? chapter.isBookmarked;
  const labelNeedle=/^#|^\d+(?:[.,]\d+)?\s*[-–]\s*#?\d/.test(normalized) ? "" : normalized.normalize("NFKC");
  const matches = chapters?.filter(chapter => (!markedOnly || marked(chapter)) &&
    (matchesQuery(chapter) || labelNeedle && tagFor(chapter)?.value.normalize("NFKC").toLowerCase().includes(labelNeedle)));
  const { rows: visible, pager, index } = useChapterGroups(matches ?? [],
    JSON.stringify([activeChapterId, normalized, markedOnly]), normalized || markedOnly ? undefined : activeChapterId);

  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
    if (!normalized && !markedOnly && list.current && activeRow.current) list.current.scrollTop = Math.max(0, activeRow.current.offsetTop - 54);
  }, [activeChapterId, chapters, normalized, markedOnly, index]);

  const targetChapter=editing && chapters?.find(ch=>ch.id===editing.target.chapter);
  const eligible=!!(editing && targetChapter && labelBook && !failed && !pending &&
    reference(labelBook,targetChapter).key===editing.target.key && (editing.existing || marked(targetChapter)));
  const editor=editing && editing.scope===scope && <EditLabel target={editing.target} existing={editing.existing}
    eligible={eligible} auth={auth} close={()=>edit(undefined)} saved={()=>void reload()}/>;
  if(!chapters?.length && editor)return <>{editor}</>;
  if (!chapters && failed) return <div role="alert" className="space-y-2">
    <p>{t("reader_continuation_failed")}</p><button type="button" className="yomi-text-link" onClick={onRetry}>{t("reader_retry_chapter_list")}</button>
  </div>;
  if (!chapters && pending) return <Waiting message="loading_chapters" shape="chapters" />;
  if (!chapters?.length) return <p>{t("chapter_list_empty")}</p>;

  return <>
    {editor}
    {offline && <p>{t("reader_saved_continuation")}</p>}
    <div className="flex items-center gap-2">
      <input type="search" ref={search} className="yomi-field min-w-0 flex-1" aria-label={t("search_chapters")}
        placeholder={t("search_chapters")+" · #80 · 80–85"} value={query} onChange={event => setQuery(event.currentTarget.value)} />
      <button type="button" className="yomi-reader-control aria-pressed:bg-ink-800 aria-pressed:text-yomi-jade" aria-label={t("chapter_bookmarked")}
        aria-pressed={markedOnly} data-tooltip="" onClick={()=>setMarkedOnly(!markedOnly)}>
        <Bookmark aria-hidden="true" className={markedOnly ? "fill-current" : undefined}/>
      </button>
    </div>
    {(markedOnly || normalized) && <div className="flex items-center justify-between gap-2 text-xs">
      <span role="status">{markedOnly && t("chapter_bookmarked")+" · "}{t(matches?.length===1?"update_chapter":"update_chapters",{count:matches?.length ?? 0})}</span>
      <button type="button" className="yomi-text-link" onClick={()=>{
        setQuery(""); setMarkedOnly(false); search.current?.focus();
      }}>{t("clear_filters")}</button>
    </div>}
    {labelError && <p role="status">{t("labels_error")} <button className="yomi-text-link" onClick={()=>void reload()}>{t("retry")}</button></p>}
    {pager}
    {message && <p className="text-xs" role="status">{message}</p>}
    {visible.length ? <div className="yomi-reader-chapter-list" ref={list}>
      {visible.map((chapter) => {
        const current = chapter.id === activeChapterId;
        const page = current ? currentPage : chapter.lastPageRead ?? 0;
        const details = [chapter.scanlator, chapter.pageCount && page < chapter.pageCount
          ? page > 0 || current ? t("page_position", { page: page + 1, total: chapter.pageCount }) : t("reader_chapter_page_count", { count: chapter.pageCount })
          : undefined].filter(Boolean).join(" · ");
        const tag=tagFor(chapter);
        const contents = <span><strong>{marked(chapter) &&
          <Bookmark aria-label={t("chapter_bookmarked")} className="me-1 inline fill-current text-yomi-jade" />}<bdi>{chapter.name}</bdi></strong>{tag && <small className="chapter-label"><bdi>{tag.value}</bdi></small>}{details && <small>{details}</small>}</span>;
        const saved = cached.has(chapter.id);
        const job = transfers[chapter.id];
        return <div className="flex min-w-0 items-center gap-1" key={chapter.id}>{current
          ? <button type="button" className="yomi-reader-chapter-option" key={chapter.id} ref={activeRow} aria-current="true" onClick={onClose}>
            {contents}<small className="yomi-reader-current-chapter">{t("reader_current_chapter")}</small></button>
          : <Link className="yomi-reader-chapter-option" key={chapter.id} to={`/reader/${chapter.id}`}
            onClick={e=>{if(!e.defaultPrevented && isPrimaryClick(e) && visitChapter?.(chapter.id))e.preventDefault()}}>
            {contents}<ChevronRight aria-hidden="true" /></Link>}
          {scope && labelBook && labels && (marked(chapter) || tag) && <button type="button"
            className="yomi-icon-button shrink-0" aria-label={t(tag?"label_edit":"label_add")+" · "+chapter.name}
            data-tooltip={t(tag?"label_edit":"label_add")}
            onClick={()=>edit({scope,target:reference(labelBook,chapter),existing:tag})}>
            <Tag aria-hidden="true"/>
          </button>}
          {saved || chapter.isDownloaded && !device ? <small className="shrink-0 text-xs">{t(saved ? "on_device" : "on_server")}</small>
            : download && job && job.mangaTitle === download.title && job.chapterName === chapter.name ? <Link to="/downloads" className="yomi-icon-button" aria-label={t("downloads")+" · "+chapter.name}><TransferGlyph job={job} /></Link>
            : requested.includes(chapter.id) ? <small>Requested</small> : download && <button className="yomi-icon-button shrink-0" type="button"
              aria-label={t(device ? "save_on_device" : "download_on_server") + " · " + chapter.name}
              aria-busy={saving===chapter.id} disabled={saving !== undefined} onClick={()=>void queue(chapter)}><TransferGlyph phase={saving===chapter.id?"queued":"ready"}/></button>}
        </div>;
      })}
    </div> : <p role="status">{t("chapter_no_filter_matches")}</p>}
  </>;
}

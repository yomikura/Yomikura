import {BookLink} from "../../app/BookNavigation";
import {EmptySpirit} from "../../components/spirit/EmptySpirit";
import {ThemedSelect} from "../../components/ui/ThemedSelect";
import { retentionHours,retentionMiB,retentionLimits,retentionLimitsKey,keepsCancelled, retentionKey, sweepCancelled, type RetentionScope } from "../../api/suwayomi/offlineCache";
import { TransferGlyph } from "../../components/ui/TransferGlyph";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { libraryInventoryKey } from "../../api/suwayomi/backendIdentity";
import { useMemo, useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, HardDrive, Pin, Trash2, Wrench, X } from "lucide-react";
import { LibraryCover } from "../../components/library/LibraryCover";
import { StorageLocations } from "../../components/settings/StorageLocations";
import { storageSize } from "../../hooks/useStorageLocations";
import { useTranslation } from "../../hooks/useTranslation";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { canSaveBrowserChapters, useDownloadStore } from "../../stores/useDownloadStore";
import type { CachedChapter } from "../../api/suwayomi/offlineCache";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import "./savedDownloads.css";

export { storageSize as formatBytes };

type Book = { id: number | string; title: string; thumbnailUrl?: string | null };

function CancelledPages({owner}: {owner: RetentionScope}) {
  const {t} = useTranslation();
  const [keep,setKeep] = useState(() => keepsCancelled(owner));
  const [limits,setLimits]=useState(()=>retentionLimits(owner));
  useEffect(()=>{
    const sync=()=>{setKeep(keepsCancelled(owner));setLimits(retentionLimits(owner))};
    window.addEventListener("storage",sync);
    return ()=>window.removeEventListener("storage",sync);
  },[owner]);
  const [retry,setRetry] = useState<{enabled:boolean;patch?:Partial<typeof limits>}>();
  const [pending,setPending] = useState(false);
  const change = async (enabled: boolean,patch?:Partial<typeof limits>) => {
    if(pending)return;
    setPending(true);
    setRetry(undefined);
    try {
      if(patch){
        if(!keepsCancelled(owner)){setKeep(false);return}
        localStorage.setItem(retentionLimitsKey(owner),JSON.stringify({...retentionLimits(owner),...patch}));
        setLimits(retentionLimits(owner));
      }else if (enabled) localStorage.setItem(retentionKey(owner), "1");
      else localStorage.removeItem(retentionKey(owner));
      setKeep(enabled);
      await sweepCancelled(owner, !enabled);
    } catch { setRetry({enabled,patch}); }
    finally { setPending(false); }
  };
  // Native disabled removes focus while Radix returns it from the popup.
  const busy=pending?{ "aria-disabled":true, onPointerDown:(e:React.PointerEvent)=>e.preventDefault(),
    onKeyDown:(e:React.KeyboardEvent)=>{if(e.key!=="Tab" && e.key!=="Escape")e.preventDefault()} }:{};
  return <div className="storage-map recovery-settings" aria-busy={pending}>
    <label className="flex w-fit cursor-pointer items-center gap-3 font-semibold">
      <input type="checkbox" checked={keep} aria-disabled={pending} onChange={event => void change(event.target.checked)} />
      {t("retain_cancelled")}
    </label>
    <p>{t("retention_note",{hours:limits.hours,mib:limits.mib})}</p>
    {keep && <div className="recovery-fields">
      <label className="yomi-preference-choice">{t("retention_duration")}
        <ThemedSelect aria-label={t("retention_duration")} value={limits.hours} {...busy}
          onValueChange={value=>void change(true,{hours:Number(value)})}>
          {retentionHours.map(n=><option key={n} value={n}>{n} h</option>)}
        </ThemedSelect>
      </label>
      <label className="yomi-preference-choice">{t("retention_budget")}
        <ThemedSelect aria-label={t("retention_budget")} value={limits.mib} {...busy}
          onValueChange={value=>void change(true,{mib:Number(value)})}>
          {retentionMiB.map(n=><option key={n} value={n}>{n} MiB</option>)}
        </ThemedSelect>
      </label>
      <p>{t("retention_shorten")}</p>
    </div>}
    {retry !== undefined && <p role="alert">{t("dq_unconfirmed")} <button className="yomi-text-link" disabled={pending} onClick={()=>void change(retry.enabled,retry.patch)}>{t("retry")}</button></p>}
  </div>;
}

export function StoragePanel({ savedBytes, onReview }: { savedBytes: number; onReview: () => void }) {
  const {t,language}=useTranslation();
  const { cachedChapters, storageUsage, storageQuota } = useDownloadStore();
  const owner = useProgressBackend();
  const complete = cachedChapters.every(chapter => chapter.totalSizeBytes > 0);
  return <div className="saved-space">
    <StorageLocations chapters={cachedChapters} />
    <aside className="storage-map">
      <header><h2>{t("dq_storage")}</h2><HardDrive aria-hidden="true" /></header>
      {storageQuota > 0 ? <>
        <p><strong>{storageSize(storageUsage,language)}</strong> {t("dq_quota",{size:storageSize(storageQuota,language)})}</p>
        {storageUsage >= storageQuota*.9 && <p role="status">{t("dq_low")}</p>}
        <progress value={storageUsage} max={storageQuota} aria-label={t("dq_estimate")} />
      </> : <p role="status">{t("dq_no_estimate")}</p>}
      <p className="storage-total">{t("dq_offline")} <strong>{!savedBytes && !complete ? t("dq_unknown") : complete ? storageSize(savedBytes,language) : t("dq_minimum",{size:storageSize(savedBytes,language)})}</strong></p>
      <p className="storage-hint">{t("dq_hint",{host:isTauri()?"WebView2":t("dq_browser")})}</p>
      {cachedChapters.length > 0 && <button type="button" className="yomi-button yomi-button-secondary" onClick={onReview}>{t("dq_review")}</button>}
    </aside>
      {owner && (owner.isDemo || owner.libraryId) && <CancelledPages owner={owner} key={retentionKey(owner)} />}
  </div>;
}

export function SavedDownloads({ activeOnly, chapters, activeDownloads, repairAvailable, onRepair, onHold, onPin, onCancel, onRetry, onDelete }: {
  activeOnly?: boolean;
  chapters: CachedChapter[];
  activeDownloads: ReturnType<typeof useDownloadStore.getState>["activeDownloads"];
  repairAvailable: boolean;
  onRepair: (chapter: CachedChapter) => Promise<void>;
  onHold: (id:number, resume:boolean) => Promise<void>;
  onPin: (chapter:CachedChapter) => Promise<void>;
  onCancel: (id: number) => void;
  onRetry: (id: number) => Promise<void>;
  onDelete: (chapter: CachedChapter) => Promise<void>;
}) {
  const { t,language } = useTranslation();
  const active = Object.entries(activeDownloads);

  const { serverBaseUrl, mockMode, activeProfileId } = useSettingsStore();
  const backend = useProgressBackend();
  const library = useQueryClient().getQueryData<{ mangas: { nodes: Book[] } }>(libraryInventoryKey(serverBaseUrl, mockMode, backend?.libraryId, activeProfileId));
  const books = useMemo(() => {
    const groups = new Map<number, CachedChapter[]>();
    for (const chapter of chapters) {
      const group = groups.get(chapter.mangaId);
      if (group) group.push(chapter);
      else groups.set(chapter.mangaId, [chapter]);
    }
    for (const group of groups.values()) group.sort((a, b) => a.chapterNumber - b.chapterNumber || b.sourceOrder - a.sourceOrder);
    return groups;
  }, [chapters]);
  const covers = useMemo(() => new Map(library?.mangas?.nodes?.map(book => [Number(book.id), book])), [library]);
  if (activeOnly && !active.length) return null;
  return <section className="space-y-3 saved-copies">
    <div className="flex items-center justify-between gap-3" data-empty={!activeOnly && !chapters.length && !active.length || undefined}>
      <h2>{t(activeOnly?"dq_jobs":"saved_chapters")}</h2>
      {!activeOnly && <small>{t("offline_count", { count: chapters.length })}</small>}
    </div>
    {active.map(([id, progress]) => {
      const label = [progress.mangaTitle, progress.chapterName].filter(Boolean).join(" · ") || t("chapter_download_action");
      return <div key={id} className="yomi-commandbar"><div className="yomi-commandbar-copy"><TransferGlyph job={progress} /><div><strong>{t(progress.pausing?"dq_pausing":progress.userPaused?"dq_stopped":progress.waitingForNetwork?"dq_metered":progress.status==="queued"?"ext_queued":progress.status==="error"?progress.repair?"dq_broken":"dq_error":progress.repair?"dq_repairing":"dq_saving")} · <bdi>{label}</bdi></strong><span>{progress.total ? t("dq_progress",{done:progress.progress,total:progress.total}) : t("wait_pages")}{progress.attempts ? " · "+t("dq_attempt",{count:progress.attempts}) : ""}{progress.error ? " · "+(progress.error.startsWith("Device storage is full.")?t("dq_full"):/^(Incomplete image|The image was interrupted)\./.test(progress.error)?t("dq_interrupted"):progress.error) : ""}</span>{progress.total > 0 && <progress value={progress.progress} max={progress.total} aria-label={label} />}</div></div><div className="flex items-center gap-2">{progress.status!=="error" && <button type="button" className="yomi-button yomi-button-secondary"
        disabled={progress.pausing} aria-label={t(progress.userPaused?"dq_resume_save":"dq_pause_save",{name:label})}
        onClick={()=>void onHold(Number(id),!!progress.userPaused)}>{t(progress.userPaused?"resume_reading":"dq_pause")}</button>}
      {progress.status === "error" && <button className="yomi-button yomi-button-secondary" onClick={() => void onRetry(Number(id))}>{t("retry")}</button>}<button className="yomi-icon-button danger" aria-label={t("dq_cancel",{name:label})} onClick={() => onCancel(Number(id))}><X /></button></div></div>;
    })}

    {!activeOnly && !chapters.length && !active.length && <div className="yomi-route-empty"><div>
      <EmptySpirit scene="offline"/>
      <h2>{t("none_saved_chapters")}</h2>
      <p>{isTauri() || canSaveBrowserChapters() ? t("save_chapters_hint") : t("browser_save_hint")}</p>
      <Link to="/library" className="yomi-button yomi-button-primary mt-5">{t("choose_book")}</Link>
    </div></div>}
    {!activeOnly && Array.from(books, ([id, group]) => {
      const first = group[0];
      const book = covers.get(id);
      const url = book?.title === first.mangaTitle && book.thumbnailUrl;
      return <div className="saved-book" key={JSON.stringify([first.libraryId, first.serverBaseUrl, first.isDemo, id])}>
        <div className="saved-book-head">
          <LibraryCover bookId={id} loading="lazy" src={url ? resolveBackendUrl(serverBaseUrl, url) : undefined} alt="" />
          <BookLink className="yomi-row-title" bookId={id}>{first.mangaTitle}</BookLink>
        </div>
        <details open={group.length === 1}>
          <summary>{t(group.length===1?"update_chapter":"update_chapters",{count:group.length})} <ChevronDown aria-hidden="true" /></summary>
          {group.map(chapter => <div className="saved-chapter" key={chapter.cacheKey}>
            <div>
              <strong dir="auto">{chapter.name}</strong>
              <small>{chapter.pinned ? t("dq_pinned")+" · " : ""}{t("reader_chapter_page_count",{count:chapter.pageCount})} · {chapter.totalSizeBytes ? storageSize(chapter.totalSizeBytes,language) : t("dq_unknown")}</small>
            </div>
            <button type="button" className="yomi-icon-button" aria-pressed={!!chapter.pinned}
              aria-label={t("dq_keep",{name:chapter.name})} data-tooltip={t("dq_protect")}
              onClick={()=>void onPin(chapter)}><Pin aria-hidden="true" className={chapter.pinned?"fill-current text-yomi-jade":""}/></button>
            <Link to={`/reader/${chapter.id}`}>{t("dq_read")}</Link>
            <button type="button" className="yomi-icon-button" disabled={!repairAvailable || !!activeDownloads[chapter.id]}
              aria-label={t("dq_repair_named",{name:chapter.name})} data-tooltip={t(repairAvailable?"dq_repair":"dq_connect")}
              onClick={() => void onRepair(chapter)}><Wrench aria-hidden="true" /></button>
            <button type="button" className="yomi-icon-button danger" aria-label={t("dq_remove",{name:chapter.name})}
              onClick={() => void onDelete(chapter)}><Trash2 aria-hidden="true" /></button>
          </div>)}
        </details>
      </div>;
    })}
  </section>;
}

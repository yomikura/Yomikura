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
    {retry !== undefined && <p role="alert">Storage change unconfirmed. <button className="yomi-text-link" disabled={pending} onClick={()=>void change(retry.enabled,retry.patch)}>Retry</button></p>}
  </div>;
}

export function StoragePanel({ savedBytes, onReview }: { savedBytes: number; onReview: () => void }) {
  const { cachedChapters, storageUsage, storageQuota } = useDownloadStore();
  const owner = useProgressBackend();
  const complete = cachedChapters.every(chapter => chapter.totalSizeBytes > 0);
  return <div className="saved-space">
    <StorageLocations chapters={cachedChapters} />
    <aside className="storage-map">
      <header><h2>Device storage</h2><HardDrive aria-hidden="true" /></header>
      {storageQuota > 0 ? <>
        <p><strong>{storageSize(storageUsage)}</strong> of ~{storageSize(storageQuota)}</p>
        {storageUsage >= storageQuota*.9 && <p role="status">Less than 10% of estimated site storage remains. Review saved copies before downloading more.</p>}
        <progress value={storageUsage} max={storageQuota} aria-label="Estimated site storage used" />
      </> : <p role="status">Storage estimate unavailable</p>}
      <p className="storage-total">Offline chapters in this library <strong>{!savedBytes && !complete ? "Unknown" : (complete ? "" : "At least ") + storageSize(savedBytes)}</strong></p>
      <p className="storage-hint">The estimated {isTauri() ? "WebView2" : "browser"} quota includes other site data. Free disk space may differ.</p>
      {cachedChapters.length > 0 && <button type="button" className="yomi-button yomi-button-secondary" onClick={onReview}>Review copies</button>}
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
  const { t } = useTranslation();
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
      <h2>{activeOnly ? "Offline saves" : t("saved_chapters")}</h2>
      {!activeOnly && <small>{t("offline_count", { count: chapters.length })}</small>}
    </div>
    {active.map(([id, progress]) => {
      const label = [progress.mangaTitle, progress.chapterName].filter(Boolean).join(" · ") || "Chapter download";
      return <div key={id} className="yomi-commandbar"><div className="yomi-commandbar-copy"><TransferGlyph job={progress} /><div><strong>{progress.pausing ? "Pausing…" : progress.userPaused ? "Paused on this device" : progress.waitingForNetwork ? "Waiting for an unmetered connection" : progress.status === "queued" ? "Queued" : progress.status === "error" ? progress.repair ? "Repair needs attention" : "Download needs attention" : progress.repair ? "Repairing" : "Saving"} · {label}</strong><span>{progress.total ? `${progress.progress} of ${progress.total} pages` : "Preparing pages"}{progress.attempts ? ` · attempt ${progress.attempts}` : ""}{progress.error ? ` · ${progress.error}` : ""}</span>{progress.total > 0 && <progress value={progress.progress} max={progress.total} aria-label={label} />}</div></div><div className="flex items-center gap-2">{progress.status!=="error" && <button type="button" className="yomi-button yomi-button-secondary"
        disabled={progress.pausing} aria-label={(progress.userPaused?"Resume save · ":"Pause save · ")+label}
        onClick={()=>void onHold(Number(id),!!progress.userPaused)}>{progress.userPaused?"Resume":"Pause"}</button>}
      {progress.status === "error" && <button className="yomi-button yomi-button-secondary" onClick={() => void onRetry(Number(id))}>Retry</button>}<button className="yomi-icon-button danger" aria-label={`Cancel download · ${label}`} onClick={() => onCancel(Number(id))}><X /></button></div></div>;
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
          <summary>{group.length} {group.length === 1 ? "chapter" : "chapters"} <ChevronDown aria-hidden="true" /></summary>
          {group.map(chapter => <div className="saved-chapter" key={chapter.cacheKey}>
            <div>
              <strong>{chapter.name}</strong>
              <small>{chapter.pinned ? "Pinned · " : ""}{chapter.pageCount} pages · {chapter.totalSizeBytes ? storageSize(chapter.totalSizeBytes) : "Size unknown"}</small>
            </div>
            <button type="button" className="yomi-icon-button" aria-pressed={!!chapter.pinned}
              aria-label={"Keep offline · "+chapter.name} data-tooltip="Protect from automatic cleanup"
              onClick={()=>void onPin(chapter)}><Pin aria-hidden="true" className={chapter.pinned?"fill-current text-yomi-jade":""}/></button>
            <Link to={`/reader/${chapter.id}`}>Read</Link>
            <button type="button" className="yomi-icon-button" disabled={!repairAvailable || !!activeDownloads[chapter.id]}
              aria-label={`Repair download of ${chapter.name}`} data-tooltip={repairAvailable ? "Repair download" : "Reconnect to repair the download"}
              onClick={() => void onRepair(chapter)}><Wrench aria-hidden="true" /></button>
            <button type="button" className="yomi-icon-button danger" aria-label={`Remove offline download ${chapter.name}`}
              onClick={() => void onDelete(chapter)}><Trash2 aria-hidden="true" /></button>
          </div>)}
        </details>
      </div>;
    })}
  </section>;
}

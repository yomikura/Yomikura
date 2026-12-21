import { useEffect, useState } from "react";
import { belongsToLibrary, getCachedChapters, getDownloadJobs, isDemoCacheRecord, type CachedChapter, type DownloadJob } from "../../api/suwayomi/offlineCache";
import { getBookNoteDrafts, type BookNoteDraft } from "../../features/manga/bookNoteStorage";
import { useArchiveCopy } from "../../locales/archive/useArchiveCopy";
import { useTranslation } from "../../hooks/useTranslation";
import { useModalFocus } from "../../hooks/useModalFocus";
import { rememberedLibrary } from "../../api/suwayomi/librarySession";
import { downloadNoteExport } from "../../features/manga/notePortability";
import { getEarlierProgress, type ProgressHead } from "../../api/suwayomi/progressStorage";

/** Recovery never fetches page URLs or sends archived drafts to a server. */
export default function EarlierLibraryData({serverBaseUrl}: {serverBaseUrl: string}) {
  const {copy} = useArchiveCopy();
  const [open, setOpen] = useState(false);
  return <details className="yomi-content-surface p-5" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">{copy.title}</summary>
    {open && <Archive serverBaseUrl={serverBaseUrl} />}
  </details>;
}

function Archive({serverBaseUrl}: {serverBaseUrl: string}) {
  const {copy, message, language} = useArchiveCopy();
  const {t} = useTranslation();
  const [chapters, setChapters] = useState<CachedChapter[]>([]);
  const [notes, setNotes] = useState<BookNoteDraft[]>([]);
  const [progress, setProgress] = useState<ProgressHead[]>([]);
  const [jobs, setJobs] = useState<DownloadJob[]>([]);
  const [reading, setReading] = useState<CachedChapter>();
  const [state, setState] = useState<"loading" | "failed" | "ready">("loading");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    Promise.all([getCachedChapters(undefined, false, undefined, true), getBookNoteDrafts(), getEarlierProgress(serverBaseUrl), getDownloadJobs()]).then(([saved, drafts, earlierProgress, earlierJobs]) => {
      if (!active) return;
      setChapters(saved.filter((chapter) => !isDemoCacheRecord(chapter) && (chapter.serverBaseUrl !== serverBaseUrl || !belongsToLibrary(chapter, serverBaseUrl))));
      setProgress(earlierProgress);
      setJobs(earlierJobs.filter((job) => !isDemoCacheRecord(job) && (job.serverBaseUrl !== serverBaseUrl || !belongsToLibrary(job, serverBaseUrl))));
      setNotes(drafts.filter((draft) => { try { const [backend, , , marker] = JSON.parse(draft.key); const [mode, url] = JSON.parse(backend); return mode === "live" && (url !== serverBaseUrl || marker !== rememberedLibrary(serverBaseUrl)?.marker); } catch { return false; } }));
      setState("ready");
    }).catch(() => { if (active) setState("failed"); });
    return () => { active = false; };
  }, [serverBaseUrl, attempt]);

  const groups = new Map<string,CachedChapter[]>();
  for (const chapter of chapters) {
    const key = JSON.stringify([chapter.serverBaseUrl,chapter.libraryId,isDemoCacheRecord(chapter)]);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(chapter);
  }
  return <>
    <p className="my-3 text-sm text-slate-400">{copy.intro}</p>
    {state === "loading" && <p role="status">{copy.loading}</p>}
    {state === "failed" && <div role="alert">
      <p>{copy.failed}</p>
      <button type="button" className="yomi-text-link" onClick={event => {
        event.currentTarget.closest("details")?.querySelector("summary")?.focus({preventScroll:true});
        setState("loading");
        retry(n=>n+1);
      }}>{t("retry")}</button>
    </div>}
    {state === "ready" && !chapters.length && !notes.length && !progress.length && !jobs.length &&
      <p role="status" className="text-sm text-slate-400">{copy.empty}</p>}
    {!!jobs.length && <div className="my-3">
      <h4 className="text-sm font-semibold">{copy.attempts}</h4>
      <ul className="mt-2 space-y-2 text-sm text-slate-400">{jobs.map(job =>
        <li key={job.jobKey}><bdi>{job.mangaTitle || copy.job}</bdi> · {job.status === "failed" ? copy.interrupted : t("transfer_paused")} · {copy.retained}</li>
      )}</ul>
    </div>}
    {!!progress.length && <div className="my-3">
      <p className="text-sm text-slate-400">{message("progress",{count:progress.length})}</p>
      <button className="yomi-button yomi-button-secondary mt-2" onClick={() => {
      const url = URL.createObjectURL(new Blob([JSON.stringify({ format: "yomikura-earlier-progress", version: 1, progress }, null, 2)], { type: "application/json" }));
      const link = document.createElement("a"); link.href = url; link.download = "yomikura-earlier-progress.json"; link.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
      }}>{copy.exportProgress}</button>
    </div>}
    {Array.from(groups, ([key,rows],index) => <section key={key}>
      <h4 className="mt-4 font-semibold">{message("group",{n:index+1,count:rows.length})}</h4>
      <p className="mb-2 text-sm">
        {rows.some(row=>!row.totalSizeBytes) && copy.min+" "}
        {message("size",{size:(rows.reduce((sum,row)=>sum+(row.totalSizeBytes||0),0)/1048576).toLocaleString(language,{maximumFractionDigits:1,minimumFractionDigits:1}),count:rows.filter(row=>row.pinned).length})}
      </p>
      <ul className="space-y-3">{rows.map(chapter => <li key={chapter.cacheKey} className="rounded-md border border-white/10 p-3">
        <p><bdi>{chapter.mangaTitle}</bdi> · <bdi>{chapter.name}</bdi></p>
        <small className="text-slate-400">{chapter.libraryId ? copy.old : copy.unknown}</small>
        <button className="yomi-button yomi-button-secondary ms-3" onClick={() => setReading(chapter)}>{copy.read}</button>
      </li>)}</ul>
    </section>)}
    <ul className="mt-3 space-y-3">{notes.map(draft => {
      const [, mangaId, title] = JSON.parse(draft.key);
      return <li key={draft.key} className="rounded-md border border-white/10 p-3">
        <p dir="auto">{title}</p>
        <p dir="auto" className="my-2 whitespace-pre-wrap break-words text-sm text-slate-400">{draft.value}</p>
        <button className="yomi-button yomi-button-secondary" onClick={() => downloadNoteExport(JSON.stringify({ format: "yomikura-notes", version: 1, createdAt: new Date().toISOString(), notes: [{ mangaId, title, value: draft.value }] }))}>{copy.note}</button>
      </li>;
    })}</ul>
    {reading && <SavedReader reading={reading} close={()=>setReading(undefined)}/>}
  </>;
}

function SavedReader({reading,close}: {reading:CachedChapter; close:()=>void}) {
  const {copy,language} = useArchiveCopy();
  const modal = useModalFocus(true, close);
  const [page, setPage] = useState(() => Math.max(0, Math.min(reading.lastPageRead ?? 0, reading.pageCount - 1)));
  return <div {...modal} role="dialog" aria-modal="true" aria-label={copy.reader}
    className="fixed inset-0 z-[100] flex flex-col bg-ink-950 p-4">
    <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
      <p><bdi>{reading.mangaTitle}</bdi> · <bdi>{reading.name}</bdi> · {copy.copy}</p>
      <button className="yomi-button yomi-button-secondary" onClick={close}>{copy.close}</button>
    </div>
    <div key={page} className="flex-1 overflow-auto text-center" tabIndex={0} role="region" aria-label={copy.copy}>
      <SavedPage reading={reading} page={page}/>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
      <button className="yomi-button yomi-button-secondary" aria-disabled={page===0}
        onClick={()=>setPage(n=>Math.max(0,n-1))}>{copy.prev}</button>
      <p role="status" dir="ltr">{(page+1).toLocaleString(language)} / {reading.pageCount.toLocaleString(language)}</p>
      <button className="yomi-button yomi-button-secondary" aria-disabled={page>=reading.pageCount-1}
        onClick={()=>setPage(n=>Math.min(n+1,reading.pageCount-1))}>{copy.next}</button>
    </div>
  </div>;
}

function SavedPage({reading,page}: {reading:CachedChapter; page:number}) {
  const {copy,message} = useArchiveCopy();
  const [images,setImages] = useState<string[]>([]);
  const [error,setError] = useState<"missing"|"broken">();
  useEffect(()=>{
    let active = true;
    const objectUrls:string[] = [];
    void (async()=>{
      const cache = await caches.open("yomikura-page-cache");
      const tiles = reading.pageTiles?.find((item) => item.index === page)?.tiles;
      const urls = tiles?.length ? tiles.map((tile) => tile.url) : [reading.cachedUrls[page] ?? reading.pages[page]];
      for (const url of urls) {
        const response = await cache.match(url);
        if (!response) { if (active) setError("missing"); return; }
        const objectUrl = URL.createObjectURL(await response.blob());
        if (!active) { URL.revokeObjectURL(objectUrl); return; }
        objectUrls.push(objectUrl);
      }
      if (active) setImages(objectUrls);
    })().catch(()=>{ if (active) setError("broken"); });
    return () => { active=false; for (const url of objectUrls) URL.revokeObjectURL(url); };
  },[reading,page]);
  if (error) return <p role="alert">{copy[error]}</p>;
  if (!images.length) return <p role="status">{copy.opening}</p>;
  return <>{images.map((url,index) => <img key={url} src={url}
    alt={message("page",{n:page+1})+(images.length>1 ? " · "+message("part",{n:index+1}) : "")}
    loading="lazy" onError={()=>setError("broken")} className="mx-auto max-w-full" />)}</>;
}

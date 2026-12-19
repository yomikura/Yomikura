import { bookPolicy } from "../../features/manga/chapterPolicy";
import { bookSequence } from "../../features/reader/readerSequencePolicy";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useTranslation } from "../../hooks/useTranslation";
import {lazy, Suspense, useMemo, useState} from "react";
import { Opening } from "../ui/Waiting";
import { formatChapterDate, parseChapterTimestamp } from "../../features/manga/chapterDate";
import { ArrowRight, Copy, ArrowRightLeft } from "lucide-react";
import {useChapterGroups} from "../../features/manga/useChapterGroups";
import {trackerChoices} from "./mangaMigration";
import { Link } from "react-router-dom";
import type { MigrationData, MigrationReview } from "./mangaMigration";

const EditionSample=lazy(()=>import("./EditionSample"));

function newest(chapters:MigrationReview["target"]["chapters"]) {
  return chapters.reduce<typeof chapters[number]|undefined>((best,row)=>
    !best || row.sourceOrder>best.sourceOrder ? row : best,undefined);
}

export function MigrationReviewPanel({ sourceName,targetName,review, selected, onSelected, replace, onReplace, canReplace, onExecute, onRefresh, onSearch, data, onData, onShowEntry, approveLabel }: {
  sourceName?:string;targetName?:string;
  review: MigrationReview; selected: Set<number>; onSelected: (selected: Set<number>) => void;
  replace: boolean; onReplace: (replace: boolean) => void; canReplace: boolean;
  onExecute: () => void; onRefresh: () => void; onSearch: () => void;
  data: MigrationData; onData: (data: MigrationData) => void;
  onShowEntry: () => void;
  approveLabel?: string;
}) {
  const {t}=useTranslation();
  const [inspect,setInspect]=useState(false);
  const [exceptions,showExceptions]=useState(false);
  const policies=useSettingsStore(s=>s.chapterPolicies);
  const downloadedOnly=useSettingsStore(s=>s.experience.downloadedOnly);
  const [origin,destination,last,next]=useMemo(()=>{
    const chapters=review.source.chapters;
    const read=chapters.reduce<typeof chapters[number]|undefined>((best,row)=>{
      const at=parseChapterTimestamp(String(row.lastReadAt))??0;
      return at>(parseChapterTimestamp(String(best?.lastReadAt))??0) ? row : best;
    },undefined);
    // Match the original book's Continue action, including its chosen group
    // and any offline restriction. This never changes the transfer plan.
    const policy=bookPolicy(policies,review.backend,review.source.id);
    if(downloadedOnly)policy.filter="downloaded";
    const ordered=bookSequence(chapters.map(c=>({...c,uploadDate:String(c.uploadDate??"")})),policy,new Set(review.deviceIds));
    const unread=ordered.find(c=>!c.isRead);
    const row=unread && review.rows.find(r=>r.source.id===unread.id);
    return [newest(chapters),newest(review.target.chapters),read,row] as const;
  },[review,policies,downloadedOnly]);
  const latest=(chapter:typeof origin)=>{
    if(!chapter)return null;
    const date=parseChapterTimestamp(String(chapter.uploadDate));
    return <span className="edition-metadata">{t("sample_latest")} · <bdi>{chapter.name}</bdi>
      {chapter.scanlator && <> · <bdi>{chapter.scanlator}</bdi></>}
      {!!date && date>0 && date<=8640000000000000 && <> · {formatChapterDate(String(chapter.uploadDate))}</>}
    </span>;
  };
  const rows=useMemo(()=>review.rows.map(row=>({...row,id:row.source.id})),[review]);
  const issues=useMemo(()=>rows.filter(row=>row.status!=="matched" || row.positionSkipped),[rows]);
  const filtered=exceptions && issues.length>0;
  const {rows:shown,pager}=useChapterGroups(filtered?issues:rows,review.target.id+":"+filtered);
  const links=trackerChoices(review.source,review.target);
  const matches = review.rows.filter((row) => row.status === "matched").length;
  const unmatched = review.rows.filter((row) => row.status === "unmatched").length;
  const ambiguous = review.rows.filter((row) => row.status === "ambiguous").length;
  const unresolved=review.prior.some(row=>row.stage==="Removing original");
  const canCopy = !unresolved && (!review.prior.length || data.reconcile) && (data.chapters || data.categories) && (!data.chapters || matches > 0 && review.target.chapters.length > 0 && selected.size > 0);
  return <div className="transfer-review space-y-4">
    <h3 className="transfer-heading" aria-label={"Review: "+review.source.title+" → "+review.target.title}>{t("edition_compare")}</h3>
    <div className="transfer-pair">
      <div><small>{t("edition_original")}</small><strong><bdi>{review.source.title}</bdi></strong>
        <span>{sourceName||"Source unavailable"} · {review.source.chapters.length} {review.source.chapters.length===1?"chapter":"chapters"}</span>{latest(origin)}</div>
      <ArrowRight aria-hidden="true"/>
      <div><small>{t("edition_target")}</small><strong><bdi>{review.target.title}</bdi></strong>
        <span>{targetName||"Source unavailable"} · {review.target.chapters.length} {review.target.chapters.length===1?"chapter":"chapters"}</span>{latest(destination)}</div>
    </div>
    {destination && <div className="edition-inspect">
      <div>
        {last && <p>{t("sample_last")} · <bdi>{last.name}</bdi></p>}
        {next && <p>{t("sample_next")} · <bdi>{next.source.name}</bdi> → <bdi>{next.target?.name ?? t(next.status==="ambiguous"?"sample_multiple":"sample_missing")}</bdi></p>}
      </div>
      <button type="button" className="yomi-button yomi-button-secondary" aria-haspopup="dialog"
        onClick={()=>setInspect(true)}>{t("sample_open")}</button>
      {inspect && <Suspense fallback={<Opening close={()=>setInspect(false)}/>}>
        <EditionSample review={review} close={()=>setInspect(false)}/>
      </Suspense>}
    </div>}
    <div className="transfer-summary">
      <span>{matches} matched · {unmatched} unmatched · {ambiguous} ambiguous</span>
      <span role="status">{data.chapters?selected.size+" selected":"Chapter transfer off"}</span>
    </div>
    <fieldset className="rounded-xl border border-white/10 p-4"><legend className="px-1 text-sm font-semibold text-slate-200">{t("edition_data")}</legend><div className="flex flex-wrap gap-6 text-sm text-slate-200"><label className="flex items-center gap-2"><input type="checkbox" checked={data.chapters} onChange={(event) => onData({ ...data, chapters: event.target.checked })} />Chapters</label><label className="flex items-center gap-2"><input type="checkbox" checked={data.categories} onChange={(event) => onData({ ...data, categories: event.target.checked })} />Categories</label></div><p className="mt-3 text-xs text-slate-400">Chapter data includes read status, bookmarks and safely matched reading positions. Categories are merged with the destination.</p></fieldset>
    {review.backend.libraryId && (review.layout || (!!review.deviceIds.length && data.chapters) || !!links.length) && <fieldset className="space-y-3 rounded-xl border border-white/10 p-4 text-sm">
      <legend>Optional copies</legend>
      {review.layout && <label className="block"><input type="checkbox" checked={!!data.layout} onChange={e=>onData({...data,layout:e.target.checked})}/> Copy saved reader layout · {review.layout.readerMode??"Default mode"} (excludes automatic downloads)</label>}
      {!!review.deviceIds.length && data.chapters && <label className="block"><input type="checkbox" checked={!!data.device} onChange={e=>onData({...data,device:e.target.checked})}/> Queue fresh device copies of selected matches ({review.deviceIds.length} saved originals). Check Downloads separately.</label>}
      {!!links.length && <div className="space-y-1"><strong>Tracker links</strong>
        {links.map(({link,reason})=><p key={link.id}>{link.tracker.name} · {link.title} · {link.private?"Private · ":""}{reason || "Link on the destination first"}</p>)}
        {links.some(entry=>entry.reason!=="Already linked") && <p>Copy and keep the original. Review Tracking on the destination before replacing. No links are changed.</p>}
      </div>}
    </fieldset>}
    {review.backend.libraryId && <p className="text-xs text-slate-300">{review.source.chapters.filter(ch=>ch.isDownloaded).length} server downloads · {review.deviceIds.length} device copies. Original downloads and tracker links stay in place. Review any pending saves in Downloads.</p>}
    {!review.guarded && <p className="text-xs text-amber-200">This server cannot check for simultaneous edits. Partial page positions will stay on the original.</p>}
    <p className="text-xs text-slate-300">If KOReader Sync is enabled on your server, it can also receive copied reading progress.</p>
    {unresolved ? <p role="alert">An earlier removal is uncertain. Check both entries in Settings → Advanced → Migration recovery.</p>
      : !!review.prior.length && <div className="space-y-2 rounded-lg border border-amber-300/40 p-3 text-sm">
        <strong>Earlier transfer · {review.prior[0].stage}</strong>
        <p>Original {review.source.inLibrary?"in library":"outside library"} · Destination {review.target.inLibrary?"in library":"outside library"}</p>
        <p>{review.rows.filter(row=>row.target && !Object.keys(row.patch).length).length} matches need no chapter changes. Wait for any server activity to finish before retrying.</p>
        <label><input type="checkbox" checked={!!data.reconcile} onChange={e=>onData({...data,reconcile:e.target.checked})}/> I reviewed both entries and want to retry</label>
      </div>}
    {!canCopy && !review.prior.length && <p role="alert" className="text-sm text-amber-200">Choose data to include. Chapter transfers need at least one safely matched chapter; you can copy categories alone.</p>}
    {data.chapters && <div className="transfer-map space-y-2" role="group" aria-label="Chapter mapping">
      <div className="transfer-summary"><h4>Chapter mapping</h4>
        {!!issues.length && <button type="button" className="yomi-button yomi-button-secondary"
          aria-pressed={filtered} onClick={()=>showExceptions(!filtered)}>{filtered?t("edition_all"):t("edition_issues",{count:issues.length})}</button>}
      </div>
      {filtered && <p className="text-xs">Showing only unmatched or ambiguous chapters and skipped positions. Your other selections still apply.</p>}
      {pager}
      {shown.map((row) => <div key={String(row.source.id)} className="rounded-lg border border-white/10 bg-ink-950/30 p-3 text-sm text-slate-300">
        <label className="flex items-start gap-3"><input type="checkbox" aria-label={`Copy ${row.source.name}`} disabled={row.status !== "matched"} checked={selected.has(Number(row.source.id))} onChange={(event) => {
          const next = new Set(selected); if (event.target.checked) next.add(Number(row.source.id)); else next.delete(Number(row.source.id)); onSelected(next);
        }} /><span>{row.source.name} → {row.target?.name ?? (row.status === "ambiguous" ? "Ambiguous match; no state will be copied" : "No match; no state will be copied")}</span></label>
        {(row.source.scanlator || row.target?.scanlator) && <small>{row.source.scanlator||"Unknown"} → {row.target?.scanlator||"Unknown"}</small>}
        {row.positionSkipped && <p className="mt-2 text-xs text-amber-200">Page position will stay unchanged because page counts differ or are unknown, translation groups differ, or the server cannot guard the position. Read status and bookmarks can still be copied.</p>}
      </div>)}
    </div>}
    <p className="text-xs text-slate-400">Existing destination completion and bookmarks are preserved. Existing destination settings and tracker links are kept. Notes are retained with both entries for recovery.</p>
    {review.notes.value && <details className="rounded-lg border border-white/10 p-3 text-sm text-slate-300"><summary>Notes to keep with the destination</summary><p className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap">{review.notes.value}</p><p className="mt-2 text-xs text-slate-400">Existing notes and unsynced versions are preserved together. The original note stays with its book.</p></details>}
    <div className="transfer-outcome" data-replace={replace}>
      <p>{replace?<ArrowRightLeft aria-hidden="true"/>:<Copy aria-hidden="true"/>}
        {replace?"The original leaves your library only after verification.":"The original stays in your library."}</p>
    <label className="flex items-center gap-3 text-sm text-slate-300"><input type="checkbox" checked={replace} disabled={!canReplace} onChange={(event) => onReplace(event.target.checked)} />Replace original in library</label>
    {!canReplace && <p className="text-xs text-slate-400">Replacement requires every chapter to match, selected reading data, original collections and compatible tracker links. You can copy the available selection and keep the original.</p>}
    </div>
    <div className="transfer-actions flex flex-wrap gap-3"><button type="button" disabled={!canCopy} onClick={onExecute} className={`yomi-button ${replace ? "yomi-button-danger" : "yomi-button-primary"}`}>{approveLabel ?? (replace ? "Copy and replace original" : "Copy and keep original")}</button><Link to={`/manga/${review.source.id}`} onClick={onShowEntry} className="yomi-button yomi-button-secondary">Show entry</Link><button type="button" onClick={onRefresh} className="yomi-button yomi-button-secondary">Refresh mapping</button><button type="button" onClick={onSearch} className="yomi-button yomi-button-secondary">Choose another title</button></div>
  </div>;
}

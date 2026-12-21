import { useTranslation } from "../../hooks/useTranslation";
import { useArchiveCopy } from "../../locales/archive/useArchiveCopy";
import {signal as alertSignal} from "../../notifications/signal";
import { useChapterGroups } from "../manga/useChapterGroups";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { createGraphqlClient } from "../../api/graphql/client";
import { isCurrentProgressBackend } from "../../api/suwayomi/progressSync";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { isTauri,useSettingsStore } from "../../stores/useSettingsStore";
import { canSaveBrowserChapters,useDownloadStore } from "../../stores/useDownloadStore";
import { useModalFocus } from "../../hooks/useModalFocus";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { readerChapterOrder, selectReaderSequence, DEFAULT_SEQUENCE_CHOICES } from "../reader/readerSequencePolicy";
import type { Chapter } from "../manga/ChapterList";
import type { ChapterPolicy } from "../manga/chapterPolicy";

type Props = {
  backend:ProgressBackend; profile:string; title:string; mangaId:number; sourceId?:string;
  chapters:Chapter[]; matches:Chapter[]; policy:ChapterPolicy; close:()=>void; offered:()=>void;
};
export default function DownloadPresets({backend,profile,title,mangaId,sourceId,chapters,matches,policy,close,offered}:Props) {
  const deviceAvailable = isTauri() || backend.isDemo || canSaveBrowserChapters();
  const serverAvailable = !backend.isDemo && !!sourceId && sourceId!=="0";
  const [device,setDevice] = useState(isTauri() || !serverAvailable);
  const [preset,setPreset] = useState("3");
  const [busy,setBusy] = useState(false);
  const { t } = useTranslation();
  const heading = t("chap_download");
  const { copy, message } = useArchiveCopy();
  const [report, setReport] = useState<
    | { kind:"checking"; name:string; n:number; count:number }
    | { kind:"result"; stopped:boolean; sent:number; skipped:number }
    | { kind:"failure"; sent:number; name?:string }
  >();
  const finish = useRef<HTMLButtonElement>(null);
  const [queue,setQueue] = useState<Set<number>>();
  const [problem,setProblem] = useState(false);
  const controller = useRef<AbortController>();
  const client = useQueryClient();
  const modal = useModalFocus(true,()=>{if(!busy)close();});
  const {cachedChapterIds,activeDownloads}=useDownloadStore();
  const current = () => isCurrentProgressBackend(backend) && profile===useSettingsStore.getState().activeProfileId;
  const sdk = (signal:AbortSignal)=>createGraphqlClient(backend.serverBaseUrl+"/api/graphql",
    {libraryId:backend.libraryId,signal},backend.isDemo?"demo":"live");
  useLayoutEffect(()=>{
    const abort = new AbortController();
    const unsubscribe = useSettingsStore.subscribe(()=>{if(!current()) controller.current?.abort();});
    if(!device) {
      setQueue(undefined); setProblem(false);
      void sdk(abort.signal).GetDownloadStatus().then(({downloadStatus})=>{
        if(!abort.signal.aborted) setQueue(new Set(downloadStatus.queue.map(row=>row.chapter.id)));
      }).catch(()=>{if(!abort.signal.aborted)setProblem(true);});
    }
    return ()=>{unsubscribe();abort.abort();controller.current?.abort();};
  },[device]);
  const selected = useMemo(()=>{
    const allowed=new Set(matches.map(ch=>ch.id));
    const order=readerChapterOrder(chapters,policy,cachedChapterIds,false);
    const sequence=selectReaderSequence(matches,{...policy,filter:"all"},cachedChapterIds,NaN,DEFAULT_SEQUENCE_CHOICES,
      {...order,ordered:order.ordered.filter(ch=>allowed.has(ch.id))});
    let start=0;
    if (preset!=="all" && preset!=="unread") order.ordered.forEach((ch,i)=>{if(ch.isRead)start=i+1;});
    const forward=new Set(order.ordered.slice(start).map(ch=>ch.id));
    const rows=sequence.filter(ch=>forward.has(ch.id) && (preset==="all" || !ch.isRead) &&
      (device ? !cachedChapterIds.has(+ch.id) && !activeDownloads[+ch.id] : !ch.isDownloaded && !queue?.has(+ch.id)));
    return preset==="all"||preset==="unread" ? rows : rows.slice(0,Number(preset));
  },[matches,chapters,policy,preset,device,cachedChapterIds,activeDownloads,queue]);
  const [snapshot,freeze]=useState<Chapter[]>();
  useLayoutEffect(()=>{
    // The focused Queue button disappears. Do not turn a repeated Enter
    // into a Stop. Once finished, respect an intentional move to the list.
    if (!busy && snapshot && modal.ref.current === document.activeElement) finish.current!.focus();
  },[busy,snapshot,modal.ref]);
  const submit=async()=>{
    if(!current() || controller.current || !selected.length) return;
    const abort=new AbortController();
    controller.current=abort;
    const api=sdk(abort.signal);
    modal.ref.current!.focus({preventScroll:true});
    freeze(selected); setBusy(true);
    let sent=0, skipped=0;
    try {
      if (!backend.isDemo) await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
      const pending=device ? new Set<number>() : new Set((await api.GetDownloadStatus()).downloadStatus.queue.map(row=>row.chapter.id));
      for(const chapter of selected){
        if(!current() || abort.signal.aborted) break;
        const id=Number(chapter.id);
        setReport({kind:"checking",name:chapter.name,n:sent+skipped+1,count:selected.length});
        const state=useDownloadStore.getState();
        if(device ? state.cachedChapterIds.has(id)||state.activeDownloads[id] : pending.has(id)){skipped++;continue;}
        if(!backend.isDemo){
          const {chapter:live}=await api.GetRemovalChapter({id});
          if (live.id!==id || live.mangaId!==mangaId || live.manga.title!==title || String(live.manga.sourceId)!==sourceId ||
              live.name!==chapter.name || live.chapterNumber!==chapter.chapterNumber || live.sourceOrder!==chapter.sourceOrder ||
              (live.scanlator??"")!==(chapter.scanlator??"")) throw Error();
          if((preset!=="all" && live.isRead) || (!device && live.isDownloaded)){skipped++;continue;}
        }
        if(!current() || abort.signal.aborted)break;
        if(device) await state.saveChapterToDevice(id,title,backend,backend.isDemo?undefined:{
          mangaId,name:chapter.name,chapterNumber:chapter.chapterNumber,sourceOrder:chapter.sourceOrder,
          scanlator:chapter.scanlator,unread:preset!=="all",sourceId,
        });
        else {
          await api.EnqueueChapterDownload({input:{id}});
          alertSignal("watchServer",backend,id);
        }
        sent++;
        if(current() && !abort.signal.aborted)offered();
      }
      setReport({kind:"result",stopped:abort.signal.aborted || !current(),sent,skipped});
    } catch {
      if(!device && !abort.signal.aborted && current())alertSignal("downloadError",backend,undefined,true);
      setReport({kind:"failure",sent,name:selected[sent+skipped]?.name});
    } finally {
      setBusy(false);
      if(!device)void client.invalidateQueries({queryKey:["downloads"]});
    }
  };
  const rows=snapshot??selected;
  const {rows:preview,pager}=useChapterGroups(rows,preset+device,undefined,busy);
  return createPortal(<div className="fixed inset-0 z-[90] grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
    <div {...modal} role="dialog" aria-modal="true" aria-label={heading} className="yomi-surface break-words max-h-[88dvh] w-full max-w-lg space-y-4 overflow-auto p-5">
      <h2 className="font-display text-2xl">{heading}</h2>
      <p dir="auto">{title}</p>
      <ThemedSelect aria-label={copy.destination} disabled={!!snapshot} value={device?"device":"server"} onValueChange={v=>setDevice(v==="device")}>
        {deviceAvailable && <option value="device">{t("dq_device")}</option>}
        {serverAvailable && <option value="server">{t("dq_server")}</option>}
      </ThemedSelect>
      <ThemedSelect aria-label={copy.preset} disabled={!!snapshot} value={preset} onValueChange={v=>setPreset(String(v))}>
        {[1,3,5,10,25].map(n=><option key={n} value={String(n)}>{t("turn_unread",{count:n})}</option>)}
        <option value="unread">{t("lib_every")}</option><option value="all">{copy.matching}</option>
      </ThemedSelect>
      <p className="text-sm text-slate-300">{copy.rules}</p>
      {!device && <p className="text-sm">{copy.queueHint}</p>}
      {(device ? !deviceAvailable : !serverAvailable) ? <p role="alert">{copy.noSpace}</p> :
       !device && !queue ? <p role="status">{problem?copy.queueError:copy.checking}</p> :
       <><strong>{rows.length===1?copy.one:message("many",{count:rows.length})}</strong>{pager}<ol className="max-h-40 overflow-auto text-sm">
        {preview.map(row=><li key={row.id} dir="auto">{row.name}{row.scanlator && " · "+row.scanlator}</li>)}
      </ol></>}
      <p role="status" dir="auto">
        {report?.kind === "checking" && message("checkRow",report)}
        {report?.kind === "result" && <>{report.stopped && copy.stopped+" "}{message("result",{sent:report.sent,skipped:report.skipped})}</>}
        {report?.kind === "failure" && <>{message("failure",{sent:report.sent})}{report.name && <> <bdi>{report.name}</bdi></>}</>}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <button ref={finish} type="button" className="yomi-button yomi-button-secondary"
          onClick={busy ? ()=>controller.current?.abort() : close}>
          {busy ? copy.stop : snapshot ? t("chapter_selection_done") : t("cancel")}
        </button>
        {!snapshot && <button className="yomi-button yomi-button-primary" disabled={!rows.length || (device ? !deviceAvailable : !serverAvailable || !queue)} onClick={()=>void submit()}>{message("submit",{count:rows.length})}</button>}
      </div>
    </div>
  </div>,document.body);
}

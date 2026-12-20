import {SpiritVisit} from "../../components/spirit/EmptySpirit";
import {BookLink,useBookListView} from "../../app/BookNavigation";
import { Waiting } from "../../components/ui/Waiting";
import {signal as alertSignal} from "../../notifications/signal";
import { TransferGlyph } from "../../components/ui/TransferGlyph";
import { setDevicePin } from "../../api/suwayomi/offlineCache";
import { LibraryCover } from "../../components/library/LibraryCover";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowUpDown, ChevronDown, GripVertical, Download, Play, Pause, Ellipsis, RefreshCw, BookOpen, HardDrive, Server, X } from "lucide-react";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { getErrorMessage } from "../../api/suwayomi/errors";
import { useTranslation } from "../../hooks/useTranslation";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { canSaveBrowserChapters, useDownloadStore } from "../../stores/useDownloadStore";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { progressBackend, type ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { rememberedLibrary, assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isCurrentProgressBackend } from "../../api/suwayomi/progressSync";
import type { GetDownloadStatusQuery } from "../../api/graphql/generated/graphql";
import { changeQueue } from "./serverQueuePriority";

const downloadClient = (backend: ProgressBackend) => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live");

import { SavedDownloads, StoragePanel, formatBytes } from "./SavedDownloads";
import "./downloads.css";

type Queue = GetDownloadStatusQuery["downloadStatus"]["queue"];
type Item = Queue[number];
const source = (item: Item) => String(item.manga.sourceId ?? "unknown");
const group = (items: Queue) => {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const key = source(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  return groups;
};

class RetryStopped extends Error {}
const ManageCopies = lazy(() => import("./ManageCopies"));
export default function DownloadsPage() {
  const { t,language } = useTranslation();
  const { confirm, notify } = useFeedback();
  const { cachedChapters, activeDownloads, loadCachedChapters, cancelDownload, retryDownload, repairChapter, restoreDownloadJobs, recoveryError } = useDownloadStore();
  const savedBytes = cachedChapters.reduce((sum, chapter) => sum + (chapter.totalSizeBytes || 0), 0);
  const sizeLabel = cachedChapters.every(c=>c.totalSizeBytes>0)?formatBytes(savedBytes,language):savedBytes?t("dq_minimum",{size:formatBytes(savedBytes,language)}):t("dq_unknown");
  const { activeProfileId, serverBaseUrl, connectionStatus, mockMode } = useSettingsStore();
  const queryClient = useQueryClient();
  const marker = rememberedLibrary(serverBaseUrl)?.marker;
  const target = useMemo(() => progressBackend(serverBaseUrl, mockMode), [serverBaseUrl, mockMode, marker]);
  const isUnconnected = (connectionStatus === "error" || connectionStatus === "disconnected") && !mockMode;

  useEffect(() => { void loadCachedChapters(); }, [loadCachedChapters, serverBaseUrl]);

  // Fetch Download Queue and Downloader state
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["downloads", target.key, target.libraryId],
    queryFn: ({ signal }) => createGraphqlClient(`${target.serverBaseUrl}/api/graphql`, { signal, libraryId: target.libraryId ?? null }, target.isDemo ? "demo" : "live").GetDownloadStatus(),
    enabled: !!serverBaseUrl && !isUnconnected,
    refetchInterval: isUnconnected ? undefined : 3000, // Poll every 3 seconds while active
  });

  const downloaderState = data?.downloadStatus?.state || "STOPPED";
  const queue = data?.downloadStatus.queue ?? [];
  const desktop = isTauri();
  const {hash,key:routeKey,state} = useLocation();
  const navigation=useNavigationType();
  const [{tab},setTab]=useBookListView({tab:hash==="#server"?1:0});
  const select=(tab:number)=>setTab({tab});
  useEffect(()=>{
    if(navigation!=="POP" && !state?.resumeEntry)select(hash==="#server"?1:0);
  },[hash,routeKey,navigation]);
  const [managing, manage] = useState(false);
  const [order, setOrder] = useState<string[]>([]);
  const [menu, setMenu] = useState<{ profile:string; item?: Item; snapshot: Queue; backend: ProgressBackend }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const groups = group(queue);
  const keys = Array.from(new Set([...order.filter(k => groups.has(k)), ...groups.keys()]));
  const change = useMutation({
    mutationFn: async ({backend, snapshot, action, item, profile=activeProfileId}: {profile?:string;backend: ProgressBackend; snapshot: Queue; action: string; item?: Item}) => {
      if (!backend.libraryId || backend.isDemo) throw Error("Reconnect to manage the queue.");
      await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
      const current = () => isCurrentProgressBackend(backend) && useSettingsStore.getState().activeProfileId === profile;
      if (!current()) throw Error("Library changed.");
      const sdk = downloadClient(backend);
      if (action === "retry" || action === "retryFailed") {
        const failed = snapshot.filter(row=>row.state==="ERROR" && (!item || row.chapter.id===item.chapter.id));
        let sent = 0;
        for (const row of failed) {
          try {
            const live = (await sdk.GetDownloadStatus()).downloadStatus.queue.find(x=>x.chapter.id===row.chapter.id);
            if (!current() || !live || live.state!=="ERROR" || live.tries!==row.tries ||
                live.manga.id!==row.manga.id || live.manga.title!==row.manga.title || source(live)!==source(row) ||
                live.chapter.name!==row.chapter.name || live.chapter.chapterNumber!==row.chapter.chapterNumber) throw Error();
            // Suwayomi resets an existing Error entry on enqueue. Never dequeue to retry.
            await sdk.EnqueueChapterDownload({input:{id:row.chapter.id}});
            if (!current()) return;
            const after = (await sdk.GetDownloadStatus()).downloadStatus.queue.find(x=>x.chapter.id===row.chapter.id);
            if (!after || after.state==="ERROR" || after.manga.id!==row.manga.id) throw Error();
            alertSignal("watchServer",backend,row.chapter.id);
            sent++;
          } catch {
            if(current())alertSignal("downloadError",backend,undefined,true);
            throw new RetryStopped(t("dq_retry_stopped",{sent,total:failed.length}));
          }
        }
        if (current()) notify(t("dq_confirmed",{count:sent}),"success");
        return;
      }
      if (action === "start") return void await sdk.StartDownloader({input:{}});
      if (action === "stop") return void await sdk.StopDownloader({input:{}});
      if (action === "clear" || action === "remove") {
        const fresh = (await sdk.GetDownloadStatus()).downloadStatus.queue;
        if (!current() || fresh.length !== snapshot.length || fresh.some((entry,i) => entry.chapter.id !== snapshot[i].chapter.id))
          throw Error("Queue changed. Review it again.");
        const ids = action==="clear" ? snapshot.map(x=>x.chapter.id) : [item!.chapter.id];
        const result = await sdk.CancelServerSeries({input:{ids}});
        const remaining = result.dequeueChapterDownloads?.downloadStatus.queue;
        if(!remaining || remaining.some(row=>ids.includes(row.chapter.id))) throw Error("Cancellation unconfirmed. Review the queue.");
        return;
      }
      await changeQueue(sdk, snapshot, action, item?.chapter.id ?? 0, current);
    },
    onError: (error,{backend}) => {if(isCurrentProgressBackend(backend)) notify(error instanceof RetryStopped ? error.message : error instanceof Error && error.message.startsWith("Pause the queue") ? t("dq_pause_first") : t("dq_change"),"error");},
    onSettled: (_,__,{backend})=>queryClient.invalidateQueries({queryKey:["downloads",backend.key,backend.libraryId]}),
  });
  const locked = isLoading || change.isPending || !target.libraryId || target.isDemo || isUnconnected || isError;
  useEffect(()=>{setOrder([]); dialog.current?.close();},[target,activeProfileId]);
  const open = (item?: Item) => {
    setMenu({profile:activeProfileId,item, snapshot:queue,backend:target});
    dialog.current?.showModal();
  };
  const command = async (action:string) => {
    dialog.current?.close();
    if (!menu || locked || !isCurrentProgressBackend(menu.backend)) return;
    const {item,snapshot}=menu;
    if (action.startsWith("retry") && !await confirm({
      title:t("dq_retry_question"), detail:t("dq_retry_info"),
      confirmLabel:t("dq_retry_yes"),
    })) return;
    const series = action==="cancelSeries";
    if (series || action==="remove" || action==="clear") {
      const subject = !item ? t("dq_all") : series ?
        t("dq_series",{book:item.manga.title,source:item.manga.source?.name || t("dq_source")}) :
        "“"+item.manga.title+" · "+item.chapter.name+"”";
      if (!await confirm({title:!item?t("dq_clear_question"):t("dq_cancel_question"),detail:t("dq_cancel_info",{subject}),confirmLabel:!item?t("dq_clear"):t("dq_cancel_yes"),danger:true})) return;
    }
    change.mutate({...menu,action,snapshot});
  };
  const grip = (item?: Item, key?:string) => ({
    onPointerDown(e:React.PointerEvent<HTMLButtonElement>){
      if(e.button!==0 || !e.isPrimary) return;
      const handle=e.currentTarget;
      handle.setPointerCapture(e.pointerId);
      const node=handle.closest<HTMLElement>(item?".dq-row":".dq-group")!;
      let dest:HTMLElement|null=null;
      const startX=e.clientX,startY=e.clientY;
      let moved=false, frame=0;
      const scroller=handle.closest("main");
      function scroll(ev: PointerEvent){
        if(!scroller || !handle.isConnected || !handle.hasPointerCapture(ev.pointerId)) return;
        const bounds=scroller.getBoundingClientRect();
        const dy=ev.clientY<bounds.top+50?-10:ev.clientY>Math.min(innerHeight,bounds.bottom)-65?10:0;
        if(dy){
          scroller.scrollTop+=dy;
          point(ev);
          frame=requestAnimationFrame(()=>scroll(ev));
        }
      }
      function clear(){
        cancelAnimationFrame(frame);
        node.classList.remove("lifting");
        dest?.classList.remove("drop-before","drop-after");
        handle.onpointermove=handle.onpointerup=handle.onlostpointercapture=null;
      }
      function point(ev:PointerEvent){
        if(!moved && Math.hypot(ev.clientY-startY,ev.clientX-startX)<5)return;
        moved=true;
        node.classList.add("lifting");
        dest?.classList.remove("drop-before","drop-after");
        dest=document.elementFromPoint(ev.clientX,ev.clientY)?.closest<HTMLElement>(item?".dq-row[data-waiting]":".dq-group")??null;
        if(!dest || dest===node || (item && dest.parentElement!==node.parentElement)){dest=null;return;}
        dest.classList.add(node.compareDocumentPosition(dest)&4?"drop-after":"drop-before");
      }
      handle.onpointermove=ev=>{cancelAnimationFrame(frame);point(ev);if(moved)scroll(ev);};
      handle.onlostpointercapture=clear;
      handle.onpointerup=ev=>{
        point(ev);
        clear();
        if(!dest || handle.disabled)return;
        if(item){
          const action=(node.compareDocumentPosition(dest)&4?"after:":"before:")+dest.dataset.id;
          change.mutate({action,backend:target,snapshot:queue,item});
        }else if(key){
          const next=keys.filter(k=>k!==key);
          next.splice(keys.indexOf(dest.dataset.group!),0,key);
          setOrder(next);
        }
      };
    },
    onKeyDown(e:React.KeyboardEvent){
      if(!["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(e.key))return;
      e.preventDefault();
      const delta=["ArrowUp","ArrowLeft"].includes(e.key)?-1:1;
      if(item){
        const list=groups.get(source(item))!.filter(x=>x.state==="QUEUED");
        const to=list[list.indexOf(item)+delta];
        if(to)change.mutate({action:(delta<0?"before:":"after:")+to.chapter.id,backend:target,snapshot:queue,item});
      }else if(key){
        const next=keys.slice(),i=keys.indexOf(key);
        if(next[i+delta]){next.splice(i,1);next.splice(i+delta,0,key);setOrder(next);}
      }
    }
  });

  const saved = <SpiritVisit entry={tab}><SavedDownloads activeOnly={tab===1} chapters={cachedChapters} activeDownloads={activeDownloads}
    repairAvailable={mockMode || connectionStatus === "connected" && !!target.libraryId && (isTauri() || canSaveBrowserChapters())}
    onPin={async chapter=>{
      try {
        await setDevicePin(chapter,()=>isCurrentProgressBackend(target) && useSettingsStore.getState().activeProfileId===activeProfileId);
        notify(chapter.pinned?"Automatic cleanup allowed again.":"Pinned on this device. Manual removal and browser storage limits still apply.","info");
      } catch { notify("Could not update pin. Check the selected library.","error"); }
      await loadCachedChapters();
    }}
    onHold={async (id,resume)=>{
      try {
        const state=useDownloadStore.getState();
        await (resume ? state.resumeDownload : state.pauseDownload)(id,target);
      } catch (error) {
        notify(error instanceof Error && error.message.startsWith("Reconnect to your library") ? error.message : "Save changed or storage is unavailable. Refresh Downloads before retrying.", "error");
      }
    }}
    onRepair={(chapter) => repairChapter(chapter.id, chapter.mangaTitle, target).catch((error) => { notify(error instanceof Error ? error.message : "Repair could not start.", "error"); })}
    onCancel={(id) => cancelDownload(id, target)} onRetry={(id) => retryDownload(id, undefined, target).catch((error) => { notify(error instanceof Error ? error.message : "Download retry could not start.", "error"); })} onDelete={async (chapter) => {
    if (await confirm({ title: t("dq_delete_question"), detail: (chapter.pinned ? t("dq_protect_note")+" " : "") + t("chapter_remove_detail",{chapter:chapter.mangaTitle+" · "+chapter.name}), confirmLabel: t("chapter_remove_action"), danger: true })) {
      if (!isCurrentProgressBackend(target)) return;
      try {
        const {removeCopies} = await import("./manualRemoval");
        const result = await removeCopies({backend:target,profile:activeProfileId,targets:[{...chapter,server:false,device:chapter}]}, "device", new AbortController().signal);
        await loadCachedChapters();
        if (result.failures.length) notify(result.failures[0],"error");
      } catch (error) { notify(error instanceof Error ? error.message : "Saved chapter could not be removed.", "error"); }
    }
  }} />
    {recoveryError && <div role="alert" className="rounded-lg border border-amber-200/20 p-3 text-sm text-slate-300">{recoveryError}<button type="button" className="ml-3 text-yomi-jade underline" onClick={() => void restoreDownloadJobs()}>{t("dq_retry")}</button></div>}</SpiritVisit>;

  const unavailable = isUnconnected || isError || !serverBaseUrl;
  const status=t(unavailable?"dq_unavailable":isLoading?"loading_server_queue":!queue.length?"dq_empty":downloaderState==="STARTED"?"dq_busy":"dq_paused");
  const [lead,accent,end]=t(tab===1?"dq_queue":cachedChapters.length?"dq_ready":"dq_save").split("*");
  const savedSummary=t("dq_saved",{count:cachedChapters.length})+" · "+sizeLabel;
  const selected=menu?.item;
  const actions=selected?[["top",t("dq_top")],["bottom",t("dq_bottom")],["seriesTop",t("dq_seriesTop")],["seriesBottom",t("dq_seriesBottom")],["remove",t("dq_remove_job")],["cancelSeries",t("dq_cancelSeries")]]:[["new",t("dq_new")],["old",t("dq_old")],["asc",t("dq_asc")],["desc",t("dq_desc")],["clear",t("dq_clear")]];
  return <div className="yomi-workspace dq">
    <div className="yomi-workspace-head"><h1 className="yomi-workspace-title">{t("downloads")}</h1><span className="yomi-status-chip">{savedSummary}</span></div>
    {tab!==2 && (desktop || tab===1 || cachedChapters.length > 0) && <div className="dq-scene" data-busy={tab===1 && queue.length>0 || undefined}><span>{tab===1?"Suwayomi":t(desktop?"dq_library":"dq_here")}</span>
      <h2>{lead}<em>{accent}</em>{end}</h2>
      <p role={tab===1 && isLoading ? "status" : undefined}>{tab===1?(unavailable||isLoading?status:t("dq_list",{count:queue.length,sources:groups.size})):desktop ? savedSummary : t("dq_web_note")}</p></div>}
    <div className="dq-tabs">{[t(desktop?"downloaded":"dq_device"),t(desktop?"activity_hub":"on_server"),t("storage")].map((name,i)=>{
      const Icon=[BookOpen,desktop?Download:Server,HardDrive][i];
      return <button key={i} aria-pressed={tab===i} onClick={()=>{manage(false);select(i);}}><Icon/>{name}{i!==2&&<small>{i===0?cachedChapters.length:unavailable||isLoading?"–":queue.length}</small>}</button>;
    })}</div>
    {tab===2?<StoragePanel savedBytes={savedBytes} onReview={()=>select(0)}/>:<>
      {((tab===0 && cachedChapters.length>0) || (tab===1 && !mockMode)) && <div className="my-3">
        <button className="yomi-text-link" aria-expanded={managing} onClick={()=>manage(!managing)}>{t(tab===0?"dq_manage":"dq_manage_server")}</button>
        {managing && <Suspense fallback={<Waiting message="wait_panel"/>}><ManageCopies key={JSON.stringify([target,activeProfileId,tab])} backend={target} server={tab===1}/></Suspense>}
      </div>}
      {tab===0&&<>{saved}<button className="dq-status" onClick={()=>{manage(false);select(1);}}>{status}</button></>}
      {isError&&<div role="alert"><h2>{t("queue_unavailable")}</h2>{getErrorMessage(error)}<button className="yomi-button" onClick={()=>refetch()}><RefreshCw/> {t("retry")}</button></div>}
      {tab===1&&<>
        {unavailable||isLoading?<p>{t("dq_access",{tab:t(desktop?"downloaded":"dq_device")})}</p>:<>
        <div className="dq-bar"><h2>{t("dq_by")}</h2><small>{status}</small>
          {!!queue.length&&<><button className="yomi-button yomi-button-secondary" disabled={locked} aria-label={t("dq_sort_label")} onClick={()=>open()}><ArrowUpDown/> {t("dq_sort")}</button>
          <button className="yomi-button yomi-button-primary" disabled={locked} onClick={()=>change.mutate({backend:target,snapshot:queue,action:downloaderState==="STARTED"?"stop":"start"})}>{downloaderState==="STARTED"?<><Pause/>{t("dq_pause")}</>:<><Play/>{t("resume_reading")}</>}</button></>}
        </div>
        {!queue.length&&<p>{t("dq_incoming")}</p>}
        <div className="dq-groups">{keys.map(key=>{
          const list=groups.get(key)!;
          const name=list[0].manga.source?.name||t("dq_source");
          return <details open key={key} data-group={key} className="dq-group">
            <summary><b aria-hidden="true">{Array.from(name)[0]}</b><strong dir="auto">{name}</strong><small>{list.length}</small><ChevronDown/></summary>
            {keys.length>1&&<button className="dq-grab dq-source" {...grip(undefined,key)} aria-label={t("dq_source_move",{name})}><GripVertical/></button>}
            {list.map(item=>{
              const waiting=item.state==="QUEUED",pct=Math.round(Math.min(1,Math.max(0,item.progress))*100);
              const url=item.manga.thumbnailUrl?resolveBackendUrl(serverBaseUrl,item.manga.thumbnailUrl):"identity/missing-cover.webp";
              return <div key={item.chapter.id} className="dq-row" data-id={item.chapter.id} data-waiting={waiting||undefined}>
                {waiting?<button className="dq-grab" disabled={locked} aria-label={t("dq_move",{name:item.chapter.name})} {...grip(item)} onClick={e=>{if(!e.detail)open(item)}}><GripVertical/></button>:
                  <TransferGlyph phase={item.state==="ERROR"?"failed":downloaderState==="STOPPED"?"paused":"active"} fraction={item.progress}/>}
                <LibraryCover cache={false} loading="lazy" src={url} alt="" className="dq-cover"/>
                <div><BookLink bookId={item.manga.id}>{item.manga.title}</BookLink>
                <small><span dir="auto">{item.chapter.name}</span>{item.state==="DOWNLOADING"?pct+"%":waiting?t("ext_queued"):item.state==="ERROR"?t("transfer_failed"):t("status_unknown")}{item.tries>0?" · "+t("dq_attempt",{count:item.tries}):""}</small>
                {!waiting&&<progress aria-label={item.chapter.name} max={100} value={pct}/>}</div>
                <button disabled={locked} aria-label={t("chapter_actions_for",{chapter:item.chapter.name})} onClick={()=>open(item)}><Ellipsis/></button>
              </div>
            })}
          </details>
        })}</div>
        {!!queue.length&&<p className="dq-hint">{t("dq_instructions")}</p>}
        </>}
        {desktop&&saved}
      </>}
    </>}
    <dialog className="dq-dialog" ref={dialog} aria-labelledby="dq-title" onClose={()=>setMenu(undefined)}>
      <div className="dq-bar"><h2 id="dq-title">{selected?.manga.title||t("server_queue")}</h2><button aria-label={t("close")} onClick={()=>dialog.current?.close()}><X/></button></div>
      <p>{selected?selected.chapter.name+" · "+t("dq_scope"):t("dq_order")}</p>
      {selected?.state==="ERROR" && <button disabled={locked} onClick={()=>void command("retry")}>{t("dq_again")}</button>}
      {!selected && queue.some(row=>row.state==="ERROR") && <button disabled={locked} onClick={()=>void command("retryFailed")}>{t("dq_failed_jobs")}</button>}
      {actions.map(([a,label])=><button key={a} disabled={locked||((a==="top"||a==="bottom")&&selected?.state!=="QUEUED")} onClick={()=>void command(a)}>{label}</button>)}
    </dialog>
  </div>;
}

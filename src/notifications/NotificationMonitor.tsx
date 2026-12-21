import {useNotificationActions} from "./actions";
import {getCachedChapter} from "../api/suwayomi/offlineCache";
import {useMatch} from "react-router-dom";
import {lazy,useEffect,useMemo,useState,useSyncExternalStore} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {useSettingsStore} from "../stores/useSettingsStore";
import {useDownloadStore} from "../stores/useDownloadStore";
import {useProgressBackend} from "../hooks/useProgressSynchronization";
import {createGraphqlClient} from "../api/graphql/client";
import {ChapterOrderBy,SortOrder,type GetDownloadStatusQuery} from "../api/graphql/generated/graphql";
import {isSelectedLibrary,libraryCheckStartedAt} from "../api/suwayomi/libraryUpdateState";
import {assertLibrarySession} from "../api/suwayomi/librarySession";
import {quickOwner} from "../app/quickDraft";
import {clearAlerts,mayEnable,permission,permitted,sendAlert} from "./delivery";
import {choiceKey,parseChoices,snapshot,subscribe,percentage,type Notice} from "./noticeModel";
import {signalName,type Signal} from "./signal";

const ChapterNotice=lazy(()=>import("../components/library/NewChapterNotice"));
// Only observe a running server queue. A vanished job can mean cancellation,
// so confirm the saved chapter independently before announcing success.
export default function NotificationMonitor(){
  useNotificationActions();
  const backend=useProgressBackend();
  const raw=useSyncExternalStore(subscribe,snapshot);
  const prefs=useMemo(()=>parseChoices(raw),[raw]);
  const profile=useSettingsStore(s=>s.activeProfileId);
  const ready=useSettingsStore(s=>s.hasHydrated && !s.experience.incognito && !s.experience.privacyCurtain);
  const connection=useSettingsStore(s=>s.connectionStatus);
  const online=connection==="connected";
  const client=useQueryClient();
  const live=!!backend?.libraryId && !backend.isDemo && online;
  const [authorized,authorize]=useState(false);
  useEffect(()=>{
    if(!ready || !prefs.enabled){authorize(false);return}
    let active=true;
    const check=()=>void permission().then(value=>{if(active)authorize(permitted(value))});
    check();
    window.addEventListener("focus",check);
    return ()=>{active=false;window.removeEventListener("focus",check)};
  },[ready,prefs.enabled]);
  const enabled=ready && prefs.enabled && authorized;
  // The shell may briefly test the connection after we already saw a run.
  // Retain its start only inside the same enabled library and preference scope.
  const observingConnection=online || connection==="testing";
  const run=useMemo(()=>({start:undefined as number|undefined,stopped:false,running:false,progress:undefined as {done:number;total:number}|undefined}),
    [backend,profile,prefs,enabled,observingConnection]);
  const checks=enabled && live && (prefs.libraryDone || prefs.libraryError || prefs.libraryProgress || prefs.chapters);
  const key=["library-update-status",backend?.key,backend?.libraryId];
  // Reuse the same queries as Activity and Updates. No idle interval here.
  const reading=useMatch("/reader/:chapterId");
  const status=useQuery({
    queryKey:key,enabled:checks, retry:false, staleTime:15000,
    queryFn:({signal})=>createGraphqlClient(backend!.serverBaseUrl+"/api/graphql",{libraryId:backend!.libraryId},"live")
      .GetLibraryUpdateStatus(undefined,undefined,AbortSignal.any([signal,AbortSignal.timeout(15000)])),
    refetchInterval:q=>q.state.status!=="error" && q.state.data?.libraryUpdateStatus?.jobsInfo?.isRunning ? 5000 : false,
    refetchIntervalInBackground:true,
  });
  useEffect(()=>{
    if(!enabled || !backend)return;
    const owner=quickOwner();
    const abort=new AbortController();
    const current=()=>!abort.signal.aborted && owner===quickOwner() && isSelectedLibrary(backend);
    const emit=(event:Notice)=>{if(current() && event.kind!=="test" && prefs[event.kind])return sendAlert(event,owner)};
    const sdk=createGraphqlClient(backend.serverBaseUrl+"/api/graphql",{libraryId:backend.libraryId??null},backend.isDemo?"demo":"live");
    const signal=()=>AbortSignal.any([abort.signal,AbortSignal.timeout(15000)]);
    const transfers=prefs.downloadProgress || prefs.downloadDone || prefs.downloadError;
    // A direct refresh can finish before its first status poll. Only
    // that explicit request may accept a first, already-finished status.
    let requested=false;
    let verifying:number|undefined;
    const sameRun=(start:number)=>current() && !run.stopped && !run.running && run.start===start;
    const checkResult=async(start?:number)=>{
      if(!start || !sameRun(start) || (!prefs.libraryError && !prefs.libraryDone))return;
      verifying=start;
      try {
        const report=(await sdk.GetLibraryUpdateResults(undefined,undefined,signal())).libraryUpdateStatus;
        if(!sameRun(start) || report.jobsInfo.isRunning)return;
        const status=await sdk.GetLibraryUpdateStatus(undefined,undefined,signal());
        if(status.libraryUpdateStatus.jobsInfo.isRunning || libraryCheckStartedAt(status.lastUpdateTimestamp?.timestamp)!==start)return;
        await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
        if(!sameRun(start))return;
        emit({kind:report.mangaUpdates.some(row=>row.status==="FAILED")?"libraryError":"libraryDone"});
      } catch {if(sameRun(start))emit({kind:"libraryError"})}
      finally{if(verifying===start)verifying=undefined}
    };
    const library=(data:Awaited<ReturnType<typeof sdk.GetLibraryUpdateStatus>>)=>{
      if(!checks || !current())return;
      const info=data?.libraryUpdateStatus?.jobsInfo;
      if(!info)return;
      const start=libraryCheckStartedAt(data.lastUpdateTimestamp?.timestamp);
      // A different run can have both started and finished between polls.
      if(verifying && verifying!==start)run.start=undefined;
      if(info.isRunning){
        requested=false;
        if(!run.running || start!==run.start)run.progress=undefined;
        if(start!==run.start)run.stopped=false;
        run.start=start;
        if(run.stopped)return;
        run.running=true;
        // Polling can outlast the cross-window throttle. Coalesce unchanged
        // counts until delivery fails, without letting a late reply reset a newer poll.
        const {finishedJobs:done,totalJobs:total}=info;
        if(!prefs.libraryProgress || (run.progress?.done===done && run.progress?.total===total))return;
        const progress={done,total};
        run.progress=progress;
        void emit({kind:"libraryProgress",done,total,percent:percentage(done,total)})?.then(sent=>{
          if(!sent && run.progress===progress)run.progress=undefined;
        });
      }else if(run.running){
        run.running=false;
        void clearAlerts("library",true);
        if(requested)run.start=start;
        requested=false;
        if(info.totalJobs>0 && info.totalJobs===info.finishedJobs)void checkResult(start);
      }
    };
    let timer:number|undefined;
    let observing=false,serverProgress=false;
    const watched=new Set<number>();
    const failed=new Set<number>();
    const serverKey=["downloads",backend.key,backend.libraryId];
    const watch=()=>{
      if(!observing || !current() || !mayEnable(owner) || !live || !transfers || timer!==undefined)return;
      timer=window.setTimeout(async()=>{
        if(!observing || !current() || !mayEnable(owner)){timer=undefined;return}
        try{
          await client.fetchQuery({queryKey:serverKey,retry:false,staleTime:0,
            queryFn:({signal})=>sdk.GetDownloadStatus(undefined,undefined,AbortSignal.any([signal,AbortSignal.timeout(15000)]))});
        }catch{if(current() && observing){
          watched.clear();observing=false;void clearAlerts("server",true);
          emit({kind:"downloadError",server:true});
        }}
        finally{timer=undefined;if(observing && current() && watched.size)watch()}
      },6000);
    };
    const verifyCompleted=async(ids:number[])=>{
      if(!prefs.downloadDone)return;
      try {
        const batch=ids.slice(0,100);
        const {chapters}=await sdk.GetUpdates({filter:{id:{in:batch}},first:batch.length,
          order:[{by:ChapterOrderBy.Id,byType:SortOrder.Desc}]},undefined,signal());
        if(!current() || !chapters.nodes.some(ch=>batch.includes(ch.id) && ch.isDownloaded))return;
        await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
        emit({kind:"downloadDone",server:true});
      } catch { /* Never infer success from disappearance. */ }
    };
    const queue=(data:GetDownloadStatusQuery)=>{
      if(!transfers || !live || !current() || !data?.downloadStatus)return;
      const {queue:rows,state}=data.downloadStatus;
      const remaining=new Set(rows.map(row=>row.chapter.id));
      const gone=[...watched].filter(id=>!remaining.has(id));
      for(const id of gone)watched.delete(id);
      for(const id of failed)if(!remaining.has(id))failed.delete(id);
      let problem=false;
      for(const row of rows){
        const id=row.chapter.id;
        if(row.state==="ERROR"){
          if(!failed.has(id))problem=true;
          failed.add(id);watched.delete(id);
        }else{
          failed.delete(id);
          if(row.state==="FINISHED"){if(watched.delete(id))gone.push(id)}
          else watched.add(id);
        }
      }
      const active=rows.find(row=>row.state==="DOWNLOADING");
      observing=state==="STARTED" && watched.size>0;
      const measuring=!!active && observing && !failed.size;
      if(serverProgress && !measuring)void clearAlerts("server",true);
      serverProgress=measuring;
      if(problem)emit({kind:"downloadError",server:true});
      else if(measuring)emit({kind:"downloadProgress",server:true,percent:percentage(active.progress,1)});
      if(gone.length && !failed.size && !observing)void verifyCompleted(gone);
      if(observing)watch();
      else if(timer!==undefined){clearTimeout(timer);timer=undefined}
    };
    // The query may already have resolved before the lazy observer mounted.
    const initial=client.getQueryData<Awaited<ReturnType<typeof sdk.GetLibraryUpdateStatus>>>(key);
    if(initial && (initial.libraryUpdateStatus?.jobsInfo.isRunning || run.running))library(initial);
    const pending=client.getQueryData<GetDownloadStatusQuery>(serverKey);
    if(pending?.downloadStatus?.state==="STARTED")queue(pending);
    const unsub=client.getQueryCache().subscribe(e=>{
      if(e.type!=="updated" || !current())return;
      const [kind,k,id]=e.query.queryKey;
      if(k!==backend.key || id!==backend.libraryId)return;
      if(e.action.type==="error" && kind==="library-update-status" && checks && run.running && !run.stopped){
        run.running=false;
        void clearAlerts("library",true);
        emit({kind:"libraryError"});
      }
      if(e.action.type!=="success")return;
      if(kind==="library-update-status")library(e.action.data);
      if(kind==="downloads")queue(e.action.data);
    });
    // The sync banner can mount before this lazy observer has permission.
    // Inspect its existing result once, without creating another query.
    const sync=client.getQueryState<{
      operations:{status:string}[];
      tracking:{libraryId?:string;trackingProfile?:string;trackingError?:unknown}[];
    }>(["progress-sync",backend.key,backend.libraryId]);
    if(!backend.isDemo && (sync?.status==="error" ||
      sync?.data?.operations?.some(op=>op.status==="blocked") ||
      sync?.data?.tracking?.some(job=>job.trackingError && (!job.trackingProfile || job.trackingProfile===profile) &&
        (job.libraryId??null)===(backend.libraryId??null))))emit({kind:"sync"});
    let deviceProgress=false;
    const devices=useDownloadStore.subscribe((s,prev)=>{
      if(!transfers || !current() || s.activeDownloads===prev.activeDownloads)return;
      const tasks=Object.values(s.activeDownloads);
      if(Object.entries(s.activeDownloads).some(([id,job])=>job.status==="error" && prev.activeDownloads[Number(id)]?.status!=="error")){
        void clearAlerts("device",true);
        emit({kind:"downloadError"});return;
      }
      const active=tasks.filter(j=>j.status==="downloading" && !j.waitingForNetwork && !j.pausing);
      if(deviceProgress && !active.length && (!prefs.downloadDone || tasks.some(j=>j.waitingForNetwork || j.pausing)))
        void clearAlerts("device",true);
      deviceProgress=active.length>0;
      if(active.length){
        const sum=(k:"progress"|"total")=>active.reduce((n,j)=>n+j[k],0);
        const ids=Object.entries(s.activeDownloads).filter(([,job])=>active.includes(job)).map(([id])=>Number(id));
        const owned=ids.map(id=>[id,s.downloadControllers[id]] as const);
        emit({kind:"downloadProgress",done:sum("progress"),total:sum("total"),
          task:{name:"pause",run:async valid=>{
            const store=useDownloadStore.getState();
            if(!valid() || !owned.every(([id,c])=>c && c===store.downloadControllers[id] && !c.signal.aborted))return;
            await Promise.all(owned.map(([id])=>store.pauseDownload(id,backend)));
            return owned.every(([id])=>useDownloadStore.getState().activeDownloads[id]?.userPaused)?"Downloads paused.":undefined;
          }},percent:active.every(j=>j.total>0)?percentage(sum("progress"),sum("total")):undefined});
      }
    });
    const receive=(e:Event)=>{
      const {backend:source,kind,id,server,...detail}=(e as CustomEvent<Signal>).detail;
      if(!current() || !source || source.key!==backend.key || source.libraryId!==backend.libraryId)return;
      if(kind==="watchLibrary"){requested=true;run.progress=undefined;run.start=undefined;run.running=true;run.stopped=false;return}
      if(kind==="closeLibrary"){requested=false;run.stopped=true;run.running=false;void clearAlerts("library",true);return}
      if(kind==="closeDevice"){void clearAlerts("device",true);return}
      if(kind==="watchServer"){if(id!=null && live && transfers){watched.add(id);observing=true;watch()}return}
      if(kind==="downloadDone" || kind==="downloadError"){
        if(!server && kind==="downloadDone" && Object.entries(useDownloadStore.getState().activeDownloads)
            .some(([other,job])=>Number(other)!==id && !job.userPaused && !job.waitingForNetwork &&
              (job.status==="queued" || job.status==="downloading")))return;
        if(kind!=="downloadDone" || !prefs.downloadDone)void clearAlerts(server?"server":"device",true);
      }
      if(kind==="downloadDone" && !server && id!=null && prefs.downloadDone){
        void getCachedChapter(backend.serverBaseUrl,id,backend.isDemo,backend.libraryId).then(saved=>{
          if(!current())return;
          if(!saved){void clearAlerts("device",true);return}
          const {cachedAt,mangaId}=saved;
          void sendAlert({kind,book:{backend,id:mangaId},task:{name:"read",run:async valid=>{
            const copy=await getCachedChapter(backend.serverBaseUrl,id,backend.isDemo,backend.libraryId);
            if(valid() && copy && copy.mangaId===mangaId && copy.cachedAt===cachedAt)return "/reader/"+id;
          }}},owner).then(sent=>{if(!sent && current())void clearAlerts("device",true)});
        }).catch(()=>{if(current())void clearAlerts("device",true)});
        return;
      }
      emit({...detail,kind,server,run:id});
    };
    const reflectPrivacy=(e:StorageEvent)=>{
      // A stale peer must not dismiss the new owner's alerts on unrelated writes.
      if(e.key && e.key!=="yomikura-settings" && e.key!==choiceKey)return;
      try {
        const saved=JSON.parse(localStorage.getItem("yomikura-settings")??"null")?.state;
        const old=JSON.parse(e.oldValue??"null")?.state;
        const changed=old && (saved?.activeProfileId!==old.activeProfileId || saved?.mockMode!==old.mockMode ||
          saved?.serverBaseUrl!==old.serverBaseUrl);
        if(!saved || saved.experience?.incognito || saved.experience?.privacyCurtain ||
          !parseChoices(snapshot()).enabled || (changed && !mayEnable(owner)))void clearAlerts();
      } catch {void clearAlerts()}
    };
    window.addEventListener("storage",reflectPrivacy);
    window.addEventListener(signalName,receive);
    return ()=>{
      // A transient probe aborts this request. Recheck its result after
      // reconnecting only if no newer run, cancellation or scope replaced it.
      if(verifying && sameRun(verifying))run.running=true;
      abort.abort();unsub();devices();clearTimeout(timer);
      window.removeEventListener(signalName,receive);window.removeEventListener("storage",reflectPrivacy);
    };
  },[backend,client,enabled,checks,live,profile,prefs,run]);
  useEffect(()=>{
    if(prefs.enabled && !ready)void clearAlerts();
    return ()=>{if(prefs.enabled)void clearAlerts()};
  },[ready,profile,backend,prefs.enabled]);
  // The reader does not mount AppShell. Reuse the same release validation there.
  const info=status.data?.libraryUpdateStatus?.jobsInfo;
  if(reading && checks && prefs.chapters && backend && !status.isError && info && !info.isRunning &&
     info.totalJobs>0 && info.finishedJobs===info.totalJobs)
    return <ChapterNotice silent backend={backend} completed={libraryCheckStartedAt(status.data?.lastUpdateTimestamp?.timestamp)}/>;
  return null;
}

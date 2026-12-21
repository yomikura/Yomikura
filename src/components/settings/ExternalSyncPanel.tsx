import { useSyncCopy, type SyncCopy } from "../../locales/sync/useSyncCopy";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createGraphqlClient } from "../../api/graphql/client";
import type { SyncControlsFragment as Controls } from "../../api/graphql/generated/graphql";
import { currentAuthRevision, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { getProgressOperations } from "../../api/suwayomi/progressStorage";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useFeedback } from "../ui/FeedbackProvider";
import { ThemedSelect } from "../ui/ThemedSelect";

const scopes = [
  ["syncDataManga","books"], ["syncDataChapters","chapters"], ["syncDataCategories","collections"],
  ["syncDataHistory","history"], ["syncDataTracking","links"],
] as const;
const strategies=[["DISABLED","disabled"],["PROMPT","ask"],["KEEP_LOCAL","keep"],["KEEP_REMOTE","use"]] as const;
const terminal=(state?:string)=>!state || state==="SUCCESS" || state==="ERROR";
const durations=[["PT0S","none"],["PT30M","halfHour"],["PT1H","hour"],["PT6H","six"],["PT24H","daily"],["PT168H","weekly"]] as const;

export default function ExternalSyncPanel(){
  const copy=useSyncCopy();
  const backend=useProgressBackend();
  const auth=useDesktopAuthRevision();
  const profile=useSettingsStore(s=>s.activeProfileId);
  const connected=useSettingsStore(s=>s.connectionStatus==="connected" && !s.experience.incognito);
  if(!backend?.libraryId || !connected || backend.isDemo)
    return <p role="status">{copy.connect}</p>;
  return <ServerControls key={JSON.stringify([backend.key,backend.libraryId,profile,auth])}
    backend={backend} profile={profile} auth={auth} copy={copy}/>;
}
type Props={copy:SyncCopy;backend:NonNullable<ReturnType<typeof useProgressBackend>>;profile:string;auth:number};
function ServerControls({backend,profile,auth,copy}:Props){
  const client=useQueryClient();
  const {confirm}=useFeedback();
  const [changes,change]=useState<Partial<Controls>>({});
  const [busy,setBusy]=useState(false);
  const [message,report]=useState<keyof SyncCopy>();
  const [started,start]=useState<string>();
  const active=useRef(false);
  useLayoutEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
  const current=()=>{
    const state=useSettingsStore.getState();
    if(!active.current || state.activeProfileId!==profile || currentAuthRevision()!==auth ||
      !isSelectedLibrary(backend) || state.connectionStatus!=="connected" || state.experience.incognito) throw Error();
  };
  const sdk=createGraphqlClient(backend.serverBaseUrl+"/api/graphql",{libraryId:backend.libraryId},"live");
  const read=async(signal?:AbortSignal)=>{
    await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
    current();
    const data=await sdk.ExternalSyncStatus(undefined,undefined,signal??AbortSignal.timeout(15000));
    current();
    await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
    current();
    if(!data.settings || !data.koSyncStatus || typeof data.settings.syncYomiEnabled!=="boolean")throw Error();
    return data;
  };
  const query=useQuery({
    queryKey:["external-sync",backend.key,backend.libraryId,profile,auth],
    queryFn:({signal})=>read(AbortSignal.any([signal,AbortSignal.timeout(15000)])),retry:false,gcTime:0,
    refetchInterval:q=>!terminal(q.state.data?.lastSyncStatus?.state) || started && (!q.state.data?.lastSyncStatus?.startDate || started===String(q.state.data.lastSyncStatus.startDate)) ? 3000 : false,
    refetchOnWindowFocus:false,
  });
  const job=query.data?.lastSyncStatus;
  const waiting=!!started && (!job?.startDate || started===String(job.startDate));
  useEffect(()=>{
    if(!started || query.isError)return;
    if(!waiting && terminal(job?.state)){
      start(undefined);
      report(job?.state==="SUCCESS"?"success":"check");
      for(const key of ["library","updates","manga","manga-trackers","categories","history"])void client.invalidateQueries({queryKey:[key]});
      return;
    }
    if(!waiting)return;
    const timer=setTimeout(()=>{start(undefined);report("timeout");},30000);
    return ()=>clearTimeout(timer);
  },[job?.state,started,waiting,client,query.isError]);
  const saved=query.data?.settings;
  if(query.isError || (!saved && !query.isPending))return <p role="alert">{copy.unavailable} <button className="yomi-text-link" onClick={()=>void query.refetch()}>{copy.retry}</button></p>;
  if(!saved)return <p role="status">{copy.loading}</p>;
  const values={...saved,...changes};
  const pending=Object.keys(changes).length>0;
  const locked=busy || waiting || !terminal(job?.state);
  const patch=(field:keyof Controls,value:unknown)=>{
    report(undefined);
    const next={...changes,[field]:value};
    if(value===saved[field])delete next[field];
    change(next);
  };
  const run=async(sync:boolean)=>{
    if(locked)return;
    setBusy(true); report(undefined);
    try {
      const groups=scopes.filter(([field])=>saved[field]).map(([,key])=>copy[key]).join(", ");
      if(!await confirm(sync ? {
        title:copy.startTitle, detail:copy.risk+" "+copy.groups+" · "+groups, confirmLabel:copy.start,
      } : {
        title:copy.saveTitle, detail:copy.scopeWarning+" "+copy.risk, confirmLabel:copy.confirm,
      }))return;
      current();
      const fresh=await read();
      if(JSON.stringify(fresh.settings)!==JSON.stringify(saved) || !terminal(fresh.lastSyncStatus?.state) ||
        fresh.lastSyncStatus?.startDate!==job?.startDate){change({});report("changed");return;}
      if(sync) {
        if((await getProgressOperations(backend)).length){report("pending");return;}
        current();
        const result=await sdk.RequestLibrarySync({input:{}},undefined,AbortSignal.timeout(30000));
        current();
        if(result.startSync?.result==="SUCCESS") {
          start(String(job?.startDate??"idle")); report("requested");
        } else report(result.startSync?.result==="SYNC_IN_PROGRESS"?"running":"blocked");
      } else {
        current();
        await sdk.SaveSyncControls({input:{settings:changes}},undefined,AbortSignal.timeout(15000));
        const verified=await read();
        if(Object.entries(changes).some(([key,value])=>verified.settings[key as keyof Controls]!==value))
          throw Error();
        change({});report("verified");
      }
    }catch{report("uncertain");}
    finally{setBusy(false);if(active.current)void query.refetch();}
  };
  const choice=(field:keyof Controls,label:string,options:ReadonlyArray<readonly [string,keyof SyncCopy]>)=>
    <label className="yomi-preference-choice"><span>{label}</span>
      <ThemedSelect aria-label={label} value={String(values[field])} disabled={locked} onValueChange={v=>patch(field,v)}>
        {!options.some(([k])=>k===values[field]) && <option value={String(values[field])}>{String(values[field])}</option>}
        {options.map(([k,name])=><option key={k} value={k}>{copy[name]}</option>)}
      </ThemedSelect>
    </label>;
  return <div className="yomi-reader-preferences mt-4 space-y-4">
    <h3>SyncYomi</h3>
    <p>{copy.intro} {copy.risk}</p>
    <p role="status">{job ? copy.last+" · "+(copy[job.state] ?? copy.check) : copy.absent}</p>
    <label className="yomi-preference-toggle"><strong>{copy.enabled}</strong>
      <input type="checkbox" checked={values.syncYomiEnabled} disabled={locked} onChange={e=>patch("syncYomiEnabled",e.target.checked)}/>
    </label>
    {choice("syncInterval",copy.schedule,durations)}
    <fieldset disabled={locked} className="flex flex-wrap gap-4 text-sm"><legend className="mb-2">{copy.scope}</legend>
      {scopes.map(([field,label])=><label key={field} className="flex items-center gap-2"><input type="checkbox" checked={values[field]} onChange={e=>patch(field,e.target.checked)}/>{copy[label]}</label>)}
    </fieldset>
    <button type="button" className="yomi-button yomi-button-secondary" disabled={locked || pending || !saved.syncYomiEnabled || !scopes.some(([field])=>saved[field])} onClick={()=>void run(true)}>{copy.now}</button>
    <h3>KOReader</h3>
    <p>{query.data?.koSyncStatus.isLoggedIn?copy.account:copy.signIn} {copy.compare}</p>
    <div className="yomi-preference-grid">
      {choice("koreaderSyncStrategyForward",copy.newer,strategies)}
      {choice("koreaderSyncStrategyBackward",copy.older,strategies)}
      {choice("koreaderSyncChecksumMethod",copy.match,[["BINARY","contents"],["FILENAME","file"]])}
      <label className="yomi-preference-choice"><span>{copy.tolerance}</span>
        <input type="number" min="0" max="100" step="any" disabled={locked} className="yomi-field" value={Number.isFinite(values.koreaderSyncPercentageTolerance)?Number((values.koreaderSyncPercentageTolerance*100).toFixed(4)):""}
          onChange={e=>patch("koreaderSyncPercentageTolerance",Math.max(1e-15,e.target.valueAsNumber/100))}/>
      </label>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="yomi-button yomi-button-primary" disabled={locked || !pending || !(values.koreaderSyncPercentageTolerance>=0 && values.koreaderSyncPercentageTolerance<=1) ||
        values.syncYomiEnabled && !scopes.some(([field])=>values[field])} onClick={()=>void run(false)}>{copy.save}</button>
      <button type="button" className="yomi-text-link" disabled={busy} onClick={()=>{change({});report(undefined);void query.refetch();}}>{copy.refresh}</button>
    </div>
    {message && <p role="status">{copy[message]}</p>}
  </div>;
}

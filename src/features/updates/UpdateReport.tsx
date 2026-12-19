import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronDown, CircleAlert, CheckCircle, RefreshCw } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import type { GetLibraryUpdateStatusQuery as Status } from "../../api/graphql/generated/graphql";
import { currentAuthRevision, subscribeDesktopAuth, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { assertLibrarySession, LIBRARY_SESSION_EVENT } from "../../api/suwayomi/librarySession";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { useTranslation } from "../../hooks/useTranslation";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { PageTurn } from "../../components/ui/Waiting";
import { finishedRun, readEditions, readFailures, retryBook, sameRun, type Edition, type Run } from "./updateReportModel";
import "./updateReport.css";

type Props = {backend:ProgressBackend; close?:()=>void};
type Scope = Props & {profile:string; auth:number; run:Run};
const statusKey=(b:ProgressBackend)=>["library-update-status",b.key,b.libraryId];

export default function UpdateReport({backend,close}:Props) {
  const auth=useDesktopAuthRevision();
  const profile=useSettingsStore(s=>s.activeProfileId);
  const allowed=useSettingsStore(s=>s.connectionStatus==="connected" && !s.experience.incognito && !s.experience.privacyCurtain);
  // Subscribe to the existing status owner. No new polling timer.
  const status=useQuery<Status>({queryKey:statusKey(backend),queryFn:skipToken});
  const run=finishedRun(status.data);
  if (!allowed || backend.isDemo || !backend.libraryId || !run || status.isError) return null;
  return <Report key={JSON.stringify([backend.key,backend.libraryId,profile,auth,run])}
    backend={backend} profile={profile} auth={auth} run={run} close={close}/>;
}

type Outcome = "retry_ok"|"retry_uncertain";
type Outcomes = Record<number,{edition:string;title:string;result:Outcome}>;
const identity=(book:Edition)=>JSON.stringify([book.id,book.title,book.sourceId,book.url]);
const active=new Map<string,number>();
const listeners=new Set<()=>void>();
function subscribe(listener:()=>void) {
  listeners.add(listener);
  return ()=>{listeners.delete(listener)};
}
function publish(key:string,id?:number) {
  if(id===undefined)active.delete(key);
  else active.set(key,id);
  listeners.forEach(fn=>fn());
}

function Report({backend,profile,auth,run,close}:Scope) {
  const {t,language}=useTranslation();
  const cache=useQueryClient();
  const [open,expand]=useState(false);
  const [page,select]=useState(0);
  const [message,setMessage]=useState<"check_busy"|"check_report_unavailable">();
  const job=useRef<AbortController>();
  const summaryRef=useRef<HTMLElement>(null);
  const pending=useSyncExternalStore(subscribe,()=>active.get(backend.key));

  const queryKey=["library-update-results",backend.key,backend.libraryId,profile,auth,run];
  const current=()=>{
    const state=useSettingsStore.getState();
    const status=cache.getQueryState<Status>(statusKey(backend));
    return state.activeProfileId===profile && currentAuthRevision()===auth && isSelectedLibrary(backend) &&
      state.connectionStatus==="connected" && !state.experience.incognito && !state.experience.privacyCurtain &&
      status?.status==="success" && sameRun(run,status.data);
  };
  const client=(signal:AbortSignal)=>createGraphqlClient(backend.serverBaseUrl+"/api/graphql",
    {signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),libraryId:backend.libraryId},"live");
  const verify=()=>assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
  const report=useQuery({
    queryKey, gcTime:0, retry:false, staleTime:Infinity,
    queryFn:async({signal})=>{
      if(!current())throw Error();
      const books=await readFailures(client(signal),run);
      await verify();
      if(!current() || signal.aborted)throw Error();
      const prior=cache.getQueryData<{outcomes:Outcomes}>(queryKey);
      return {books,outcomes:prior?.outcomes ?? {} as Outcomes};
    },
  });
  const snapshot=report.data;
  const size=20;
  const slice=snapshot?.books.slice(page*size,(page+1)*size) ?? [];
  const editions=useQuery({
    queryKey:[...queryKey,"editions",slice],enabled:open && !!slice.length && report.isSuccess,
    gcTime:0,retry:false,staleTime:Infinity,
    queryFn:async({signal})=>{
      if(!current())throw Error();
      const api=client(signal);
      const rows=await readEditions(api,slice);
      if(!sameRun(run,await api.GetLibraryUpdateStatus()))throw Error();
      await verify();
      if(!current() || signal.aborted)throw Error();
      return rows.sort((a,b)=>(a.source??"").localeCompare(b.source??"") || a.id-b.id);
    },
  });
  const busy=pending!==undefined || report.isFetching || editions.isFetching;
  useLayoutEffect(()=>{
    const cancel=()=>job.current?.abort();
    const check=()=>{if(!current())cancel()};
    const settings=useSettingsStore.subscribe(check);
    const credentials=subscribeDesktopAuth(cancel);
    window.addEventListener(LIBRARY_SESSION_EVENT,check);
    window.addEventListener("storage",check);
    return ()=>{
      settings(); credentials(); cancel();
      window.removeEventListener(LIBRARY_SESSION_EVENT,check);
      window.removeEventListener("storage",check);
    };
  },[]);
  const retry=async(books:Edition[])=>{
    if(busy || !snapshot || !books.length || job.current || active.has(backend.key) || !current())return;
    const controller=new AbortController();
    job.current=controller;
    const valid=()=>!controller.signal.aborted && current();
    setMessage(undefined);
    publish(backend.key,books[0].id);
    const perform=async()=>{
      const latest=await readFailures(client(controller.signal),run);
      await verify();
      const failed=new Map(latest.map(b=>[b.id,b.title]));
      if (!valid() || books.some(b=>failed.get(b.id)!==b.title)) throw Error();
      for (const book of books) {
        if (!valid()) break;
        publish(backend.key,book.id);
        let outcome:Outcome="retry_ok";
        try {
          await retryBook(client(controller.signal),run,book,valid,verify);
        } catch { outcome="retry_uncertain"; }
        if(!valid())break;
        cache.setQueryData<typeof snapshot>(queryKey,old=>old && ({
          ...old,outcomes:{...old.outcomes,[book.id]:{edition:identity(book),title:book.title,result:outcome}},
        }));
        if(outcome==="retry_uncertain") break;
        void cache.invalidateQueries({queryKey:["manga",String(book.id),backend.serverBaseUrl,false]});
      }
    };
    try {
      // Do not queue behind another window and silently replay its request.
      if(navigator.locks) await navigator.locks.request("yomikura-retry:"+backend.libraryId,{ifAvailable:true},async lock=>{
        if(!lock){if(valid())setMessage("check_busy");return}
        if(valid())await perform();
      });
      else await perform();
    } catch { if(valid())setMessage("check_report_unavailable"); }
    finally {
      publish(backend.key);
      job.current=undefined;
      if(current()){
        void cache.invalidateQueries({queryKey:statusKey(backend)});
        void cache.invalidateQueries({queryKey:["updates",backend.key,backend.libraryId]});
        void cache.invalidateQueries({queryKey:["library",backend.serverBaseUrl,false]});
      }
    }
  };
  const waiting=<span className="wait-label" role="status"><PageTurn/>{t("check_report_loading")}</span>;
  if(report.isPending)return waiting;
  if(report.isError || !snapshot)return <p role="status">{t("check_report_unavailable")} <button className="yomi-text-link" onClick={()=>void report.refetch()}>{t("retry")}</button></p>;
  const {books,outcomes}=snapshot;
  const rows=editions.data??[];
  const outcomeFor=(book:Edition)=>{
    const saved=outcomes[book.id];
    return saved?.edition===identity(book) ? saved.result : undefined;
  };
  const left=rows.filter(b=>outcomeFor(b)!=="retry_ok");
  const remaining=left.length>0 || books.some(b=>outcomes[b.id]?.title!==b.title || outcomes[b.id].result!=="retry_ok");
  const summary=t("check_report_summary",{ok:run.total-books.length,failed:books.length,skipped:run.skipped});
  if(!books.length)return close ? <span>{summary}</span> : null;
  const blocked=message==="check_report_unavailable" || editions.isError;
  return <details className="update-report" open={open} onToggle={e=>expand(e.currentTarget.open)}>
    <summary ref={summaryRef}>
      {remaining?<CircleAlert aria-hidden="true"/>:<CheckCircle aria-label={t("retry_ok")}/>}
      <span><strong>{t("check_report_title")}</strong><small>{summary}</small></span>
      {busy?<PageTurn/>:<ChevronDown aria-hidden="true"/>}
    </summary>
    <p>{t("check_report_hint")} <time dateTime={new Date(run.start).toISOString()}>{new Date(run.start).toLocaleString(language,{dateStyle:"medium",timeStyle:"short"})}</time></p>
    {blocked ? <p role="alert">{t("check_report_unavailable")} <button className="yomi-text-link" onClick={()=>{
      summaryRef.current?.focus(); setMessage(undefined); select(0); void cache.invalidateQueries({queryKey});
    }}>{t("retry")}</button></p> : editions.isPending || report.isFetching ? waiting : <>
      {message && <p role="status">{t(message)}</p>}
      <ul key={page}>
        {rows.map(book=>{
          const duplicate=rows.some(b=>b.id!==book.id && b.title===book.title && b.source===book.source);
          const source=(book.source || "#"+book.sourceId)+(duplicate?" · #"+book.id:"");
          const outcome=outcomeFor(book);
          const done=outcome==="retry_ok";
          return <li key={book.id}>
            <span><Link to={"/manga/"+book.id} onClick={close}><bdi>{book.title}</bdi><small><bdi>{source}</bdi></small></Link>
              {outcome && <small role="status">{t(outcome)}</small>}</span>
            <button type="button" className="yomi-button yomi-button-secondary"
              aria-disabled={busy||done} aria-label={t(done?"retry_ok":"retry")+" · "+book.title+" · "+source}
              onClick={()=>{if(!busy && !done)void retry([book])}}>
              {done?<CheckCircle aria-hidden="true"/>:pending===book.id?<PageTurn/>:<><RefreshCw aria-hidden="true"/>{t("retry")}</>}
            </button>
          </li>;
        })}
      </ul>
      {books.length>size && <p>
        <button type="button" className="yomi-icon-button" aria-label={t("reader_previous_short")} disabled={busy || !page} onClick={()=>select(page-1)}>←</button>
        {page+1} / {Math.ceil(books.length/size)}
        <button type="button" className="yomi-icon-button" aria-label={t("reader_next_short")} disabled={busy || (page+1)*size>=books.length} onClick={()=>select(page+1)}>→</button>
      </p>}
      {rows.length>1 && left.length>0 && <button type="button" className="yomi-button yomi-button-secondary"
        aria-disabled={busy} onClick={()=>{
          if(!busy){summaryRef.current?.focus({preventScroll:true});void retry(left)}
        }}>
        {busy?t("wait_refresh"):t("check_retry_all",{count:left.length})}
      </button>}
    </>}
  </details>;
}

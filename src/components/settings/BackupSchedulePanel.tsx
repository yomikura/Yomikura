import { useBackupCopy } from "../../locales/backup/useBackupCopy";
import { useTranslation } from "../../hooks/useTranslation";
import {useState,useRef} from "react";
import {useQuery} from "@tanstack/react-query";
import {archiveSections, backupFlags} from "../../api/suwayomi/backupFlags";
import {type RestoreFlags} from "../../api/suwayomi/backupUpload";
import {useFeedback} from "../ui/FeedbackProvider";
import {backupOwner, checkBackupOwner} from "../../api/suwayomi/backupOwner";
import {type ProgressBackend} from "../../api/suwayomi/backendIdentity";
import {assertLibrarySession} from "../../api/suwayomi/librarySession";
import {pendingLibraryRestore} from "../../api/suwayomi/restoreIdentity";
import {subscribeDesktopAuth} from "../../api/suwayomi/desktopAuth";
import {useSettingsStore} from "../../stores/useSettingsStore";
import {createGraphqlClient} from "../../api/graphql/client";
import type {BackupScheduleFieldsFragment as Schedule} from "../../api/graphql/generated/graphql";
import {ThemedSelect} from "../ui/ThemedSelect";

export function SectionChoices({value,onChange,disabled=false}:{
  value:RestoreFlags;onChange:(next:RestoreFlags)=>void;disabled?:boolean;
}) {
  const { t } = useTranslation();
  const { copy, sectionName } = useBackupCopy();
  return <fieldset disabled={disabled} className="space-y-2">
    <legend className="mb-2 font-semibold">{t("backup_sections")}</legend>
    {archiveSections.map(([key])=>{
      const blocked=!value.includeManga && ["includeChapters","includeHistory","includeTracking"].includes(key);
      return <label key={key} className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={!blocked && value[key]} disabled={blocked}
          onChange={event=>onChange({...value,[key]:event.target.checked})}/>
        {sectionName(key, value.includeManga)}
      </label>;
    })}
    <p className="text-xs leading-5 text-slate-400">{copy.dependencies}</p>
  </fieldset>;
}

function sections(s:Schedule):RestoreFlags {
  return {includeManga:s.autoBackupIncludeManga,includeCategories:s.autoBackupIncludeCategories,
    includeChapters:s.autoBackupIncludeChapters,includeHistory:s.autoBackupIncludeHistory,
    includeTracking:s.autoBackupIncludeTracking,includeClientData:s.autoBackupIncludeClientData,
    includeServerSettings:s.autoBackupIncludeServerSettings};
}

const supported = /^v?(2\.3\.2243|2\.4\.2373)$/;
export function ServerSchedule({backend}:{backend:ProgressBackend}) {
  const { t, language } = useTranslation();
  const { copy, message: format, describe } = useBackupCopy();
  const owner = backupOwner();
  const {confirm}=useFeedback();
  const [busy,setBusy]=useState(false);
  const [message,status]=useState("");
  const [draft,edit]=useState<Schedule>();
  const baseline = useRef<Schedule>();
  const changed = (a:Schedule|undefined,b:Schedule|undefined) => JSON.stringify(a)!==JSON.stringify(b);
  const sdk=createGraphqlClient(backend.serverBaseUrl+"/api/graphql",{libraryId:backend.libraryId},"live");
  const read=async()=>{
    const data=await sdk.BackupSchedule(undefined,undefined,AbortSignal.timeout(12000));
    if(!data.settings || !Number.isInteger(data.settings.backupInterval) || !Number.isInteger(data.settings.backupTTL) ||
        typeof data.settings.backupTime!=="string" || !Object.values(sections(data.settings)).every(v=>typeof v==="boolean")) throw Error("Incomplete schedule");
    if(data.aboutServer?.name!=="Suwayomi-Server" || !supported.test(data.aboutServer.version) || !data.settings)
      throw Error("Unsupported schedule");
    return data.settings;
  };
  const query=useQuery({queryKey:["backup-schedule",owner,backend.libraryId],queryFn:read,retry:false,
    refetchOnWindowFocus:false,refetchOnReconnect:false,staleTime:0});
  const saved=query.data;
  if(query.isError)return <p role="status">{copy.unavailable} <button type="button" className="yomi-text-link" onClick={()=>void query.refetch()}>{copy.retry}</button></p>;
  if(!saved)return <p role="status">{copy.checking}</p>;
  const value=draft??saved;
  const patch=(changes:Partial<Schedule>)=>{if (!draft) baseline.current=saved;status("");edit({...value,...changes});};
  const updateSections=(flags:RestoreFlags)=>patch({
    autoBackupIncludeManga:flags.includeManga,autoBackupIncludeCategories:flags.includeCategories,
    autoBackupIncludeChapters:flags.includeManga && flags.includeChapters,autoBackupIncludeHistory:flags.includeManga && flags.includeHistory,
    autoBackupIncludeTracking:flags.includeManga && flags.includeTracking,autoBackupIncludeClientData:flags.includeClientData,
    autoBackupIncludeServerSettings:flags.includeServerSettings,
  });
  const check=()=>{
    checkBackupOwner(owner);
    if(useSettingsStore.getState().connectionStatus!=="connected" || pendingLibraryRestore(backend.serverBaseUrl))
      throw Error("Review connection");
  };
  const validTime=/^([01]?\d|2[0-3]):[0-5]\d$/.test(value.backupTime);
  async function apply(){
    if(!draft || !saved || busy)return;
    if(changed(baseline.current,saved)){
      edit(undefined);status(copy.changed);return;
    }
    const diff=Object.fromEntries(Object.entries(draft).filter(([key,v])=>saved[key as keyof Schedule]!==v));
    if(!Object.keys(diff).length){edit(undefined);return;}
    let flags;
    try {flags=draft.backupInterval ? backupFlags(sections(draft)) : sections(draft);} catch {status(copy.required);return;}
    setBusy(true);
    try {
      if (!await confirm({
        title: copy.confirm, confirmLabel: copy.save, cancelLabel: t("cancel"),
        detail: [
          draft.backupInterval ? [copy.time + " " + draft.backupTime,
            format("interval", { days: draft.backupInterval }), describe(flags)].join(" · ") + (language === "ja" || language === "zh" ? "。" : ".") : copy.disable,
          draft.backupTTL ? format("prune", { days: draft.backupTTL }) : copy.keep,
          copy.everyone,
        ].join(" "),
      })) return;
      check();
      const fresh=await read();
      check();
      if(changed(saved,fresh)){
        edit(undefined);await query.refetch();status(copy.changed);return;
      }
      await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
      check();
      const barrier=new AbortController();
      const stopAuth=subscribeDesktopAuth(()=>barrier.abort());
      const stop=useSettingsStore.subscribe(()=>{try{check();}catch{barrier.abort();}});
      try {
        await sdk.SaveBackupSchedule({input:{settings:diff}},undefined,AbortSignal.any([barrier.signal,AbortSignal.timeout(15000)]));
      } finally {stop();stopAuth();}
      check();
      const verified=await query.refetch({throwOnError:true});
      check();
      if(changed(verified.data,draft))throw Error("Unconfirmed");
      edit(undefined);
      status(copy.verified);
    } catch {
      edit(undefined);
      status(copy.unconfirmed);
      if (backupOwner()===owner) void query.refetch();
    } finally {setBusy(false);}
  }
  return <div className="mt-4 space-y-4 text-sm">
    <p className="text-slate-400">{copy.running}</p>
    <fieldset disabled={busy || query.isFetching} className="space-y-3">
      <label className="yomi-preference-choice">{copy.schedule}
        <ThemedSelect aria-label={copy.schedule} value={value.backupInterval} disabled={busy || query.isFetching} onValueChange={v=>patch({backupInterval:Number(v)})}>
          {Array.from(new Set([0,1,2,3,7,14,value.backupInterval])).map(n=><option key={n} value={n}>{n===0 ? copy.off : n===1 ? copy.daily : format("interval", { days:n })}</option>)}
        </ThemedSelect>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>{copy.time}<input className="yomi-field mt-1 w-full" type="time" value={value.backupTime ? value.backupTime.padStart(5,"0") : ""} onChange={e=>patch({backupTime:e.target.value})}/></label>
        <label>{copy.days}<input className="yomi-field mt-1 w-full" type="number" min="0" max="2147483647" value={Number.isFinite(value.backupTTL)?value.backupTTL:""} onChange={e=>patch({backupTTL:e.target.valueAsNumber})}/></label>
      </div>
      <SectionChoices value={sections(value)} onChange={updateSections}/>
      <div className="flex flex-wrap gap-3">
        <button className="yomi-button yomi-button-primary" type="button" disabled={!draft || !validTime || !Number.isSafeInteger(value.backupTTL) || value.backupTTL<0 || value.backupTTL>2147483647} onClick={()=>void apply()}>{copy.review}</button>
        <button type="button" className="yomi-text-link" onClick={()=>{edit(undefined);status("");void query.refetch();}}>{copy.reload}</button>
      </div>
    </fieldset>
    {message && <p role="status">{message}</p>}
  </div>;
}

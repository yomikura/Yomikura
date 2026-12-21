import { lazy, Suspense, useEffect, useRef } from "react";
import { ProgressSyncStatus } from "../ProgressSyncStatus";
import { Link, useMatch } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, HardDrive, Server, X } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useTranslation } from "../../hooks/useTranslation";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { TransferGlyph, transferPhase } from "../ui/TransferGlyph";
import "./activity.css";

const UpdateReport=lazy(()=>import("../../features/updates/UpdateReport"));

// Observe existing status queries only while open. Commands remain with their owners.
export default function ActivityPanel({close}: {close: () => void}) {
  const {t,language} = useTranslation();
  const reading = useMatch("/reader/:chapterId");
  const backend = useProgressBackend();
  const online = useSettingsStore(s => s.mockMode || s.connectionStatus === "connected");
  const privateMode = useSettingsStore(s => s.experience.incognito || s.experience.privacyCurtain);
  const jobs = Object.entries(useDownloadStore(s => s.activeDownloads));
  const backup = useSettingsStore(s=>s.scheduledBackupStatus);
  const dialog = useRef<HTMLDialogElement>(null);
  const enabled = !!backend && online && (!!backend.libraryId || backend.isDemo);
  const client = (signal: AbortSignal) => createGraphqlClient(backend!.serverBaseUrl+"/api/graphql",
    {signal,libraryId:backend!.libraryId ?? null},backend!.isDemo?"demo":"live");
  const checks = useQuery({
    queryKey:["library-update-status",backend?.key,backend?.libraryId],
    queryFn:({signal})=>client(signal).GetLibraryUpdateStatus(), enabled:enabled && !backend?.isDemo, refetchInterval:5000,
  });
  const server = useQuery({
    queryKey:["downloads",backend?.key,backend?.libraryId],
    queryFn:({signal})=>client(signal).GetDownloadStatus(), enabled:enabled && !backend?.isDemo, refetchInterval:4000,
  });
  const info = checks.data?.libraryUpdateStatus?.jobsInfo;
  const queue = server.data?.downloadStatus.queue ?? [];
  const count = (n:number) => n.toLocaleString(language);
  useEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    return () => node.close();
  },[]);
  const unavailable = <span>{t("status_unknown")}</span>;
  return <dialog ref={dialog} className="room-inventory room-activity" aria-modal="true" aria-label={t("activity_hub")}
    onClick={event=>{event.stopPropagation();if(event.target===dialog.current)close()}}
    onCancel={event=>{event.preventDefault();close()}}>
    <div>
      <header><h2>{t("activity_hub")}</h2><button type="button" className="yomi-icon-button" aria-label={t("close")} onClick={close}><X/></button></header>
      {reading && !privateMode && <ProgressSyncStatus activity />}
      <section data-idle={backend?.isDemo || enabled && !!info && !info.isRunning || undefined}>
        <h3><BookOpen/>{t("updates")}</h3>
        {backend?.isDemo ? t("no_activity") : !enabled || checks.isError ? unavailable : checks.isPending ? t("loading_updates") :
          !info ? unavailable : info.isRunning ? <><strong>{t("checking_titles")}</strong>
            {!!info.totalJobs && <><span>{count(info.finishedJobs ?? 0)} / {count(info.totalJobs)}</span>
            <progress max={info.totalJobs} value={info.finishedJobs ?? 0} aria-label={t("updates")}/></>}
          </> : !privateMode && backend && info.totalJobs>0 && info.finishedJobs===info.totalJobs ?
            <Suspense fallback={<span role="status">{t("check_report_loading")}</span>}>
              <UpdateReport backend={backend} close={close}/>
            </Suspense> : t("no_activity")}
      </section>
      <section data-idle={!jobs.length || undefined}>
        <h3><HardDrive/>{t("on_device")}{jobs.length>0 && <b>{count(jobs.length)}</b>}</h3>
        {!jobs.length && t("no_activity")}
        {jobs.slice(0,5).map(([id,job])=><div key={id}>
          <TransferGlyph job={job} />
          <span><bdi>{privateMode ? t("downloads") : job.chapterName || job.mangaTitle || t("downloads")}</bdi>
          <small>{t(phaseLabels[transferPhase(job)])}</small></span>
          {!!job.total && <b>{count(job.progress)} / {count(job.total)}</b>}
        </div>)}
      </section>
      {!backend?.isDemo && <section data-idle={enabled && server.isSuccess && !queue.length || undefined}>
        <h3><Server/>{t("on_server")}{enabled && server.isSuccess && queue.length>0 && <b>{count(queue.length)}</b>}</h3>
        {!enabled || server.isError ? unavailable : server.isPending ? t("loading_server_queue") :
          !queue.length ? t("no_activity") : queue.slice(0,5).map(item=>{
            const phase = item.state==="ERROR" ? "failed" : item.state==="QUEUED" ? "queued" :
              server.data.downloadStatus.state==="STOPPED" ? "paused" : "active";
            return <div key={item.chapter.id}><TransferGlyph phase={phase} fraction={item.progress}/>
              <span><bdi>{privateMode ? t("downloads") : item.manga.title+" · "+item.chapter.name}</bdi><small>{t(phaseLabels[phase])}</small></span>
            </div>;
          })}
      </section>}
      {!backend?.isDemo && !privateMode && (backup==="running" || backup==="error") &&
        <section><Link className="yomi-text-link" to="/settings/backup" onClick={close}>
          {backup==="running"?t("activity_backup"):t("activity_failure")}
        </Link></section>}
      <footer><Link className="yomi-text-link" style={{marginInlineEnd:"auto"}} to="/settings/library#system-notifications" onClick={close}>{t("activity_notifications")}</Link><Link to="/updates" className="yomi-button yomi-button-secondary" onClick={close}>{t("updates")}</Link>
        <Link to={queue.length && !jobs.length ? "/downloads#server" : "/downloads"} className="yomi-button yomi-button-primary" onClick={close}>{t("downloads")}</Link></footer>
    </div>
  </dialog>;
}
const phaseLabels = {queued:"update_download_queued", active:"update_download_active", paused:"transfer_paused",
  waiting:"transfer_wait", failed:"transfer_failed", ready:"downloads", saved:"on_device"} as const;

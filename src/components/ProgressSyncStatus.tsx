import { useTranslation } from "../hooks/useTranslation";
import {useEffect} from "react";
import {signal as alertSignal} from "../notifications/signal";
import {useSettingsStore} from "../stores/useSettingsStore";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { dismissTracking, getPendingTracking, getProgressOperations, retryBlockedProgress } from "../api/suwayomi/progressStorage";
import { PROGRESS_CONFLICT, PROGRESS_EDITION, PROGRESS_LIBRARY, resolveProgressConflict, synchronizeProgress } from "../api/suwayomi/progressSync";
import { useProgressBackend } from "../hooks/useProgressSynchronization";
import { useFeedback } from "./ui/FeedbackProvider";
import type { ProgressOperation } from "../api/suwayomi/progressStorage";
import { synchronizeTracking } from "../api/suwayomi/trackingSync";

function ConflictActions({ operation }: { operation: ProgressOperation }) {
  const { t } = useTranslation();
  const { confirm, notify } = useFeedback();
  const { pathname } = useLocation();
  const resolve = async (saved: boolean) => {
    const { mangaTitle: book, chapterName: chapter } = operation.chapter;
    if (!await confirm({
      title: t("sync_review"),
      detail: t(saved ? "sync_apply" : "sync_discard", { book, chapter }),
      confirmLabel: t(saved ? "sync_device" : "sync_library"),
    })) return;
    try {
      await resolveProgressConflict(operation.backend, operation.chapter.chapterId, saved, operation.sequence);
      if (pathname.startsWith("/reader/")) window.location.reload();
    }
    catch {
      // A failed lookup may include private server details. The pending
      // choice stays available until the operation is confirmed.
      notify(t("action_sync"), "error");
    }
  };
  return <div className="mt-1 flex flex-wrap gap-x-3">
    <button type="button" className="font-semibold text-yomi-jade underline" onClick={() => void resolve(true)}>{t("sync_device")}</button>
    <button type="button" className="font-semibold text-yomi-jade underline" onClick={() => void resolve(false)}>{t("sync_library")}</button>
  </div>;
}

export function ProgressSyncStatus({ chapter, activity }: { chapter?: number; activity?: boolean }) {
  const backend = useProgressBackend();
  const { t } = useTranslation();
  const { confirm, notify } = useFeedback();
  const status = useQuery({ queryKey: ["progress-sync", backend?.key,backend?.libraryId], queryFn: async () => ({ operations: await getProgressOperations(backend!), tracking: await getPendingTracking(backend!) }), enabled: !!backend, retry: false });
  const operations = status.data?.operations ?? [];
  const profile=useSettingsStore(s=>s.activeProfileId);
  const tracking = (status.data?.tracking ?? []).filter(head=>(head.libraryId??null)===(backend?.libraryId??null) && (!head.trackingProfile || head.trackingProfile===profile));
  const reading = chapter != null;
  const blocked = operations.find(op => op.status === "blocked" && (!reading || op.chapter.chapterId === chapter));
  const trackerError = tracking.find((head) => head.trackingError)?.trackingError;
  const needsReview = !activity && !!(operations.some(op => op.status === "blocked") || trackerError || status.error);
  useEffect(()=>{
    if(needsReview && backend && !backend.isDemo)alertSignal("sync",backend);
  }, [needsReview,backend]);
  if (!backend || backend.isDemo || (!status.error && !operations.length && !tracking.length)) return null;
  // A failed local write has its own retry in ReaderPage. Other queue
  // information belongs in Activity unless the current chapter needs a choice.
  if (reading && (!blocked || status.error)) return null;
  // Older queues store the explanation as text. Preserve unknown reasons.
  const translated = t("sync_review") !== "sync_review";
  const reason = !translated ? blocked?.error
    : blocked?.error === PROGRESS_CONFLICT ? t("sync_position")
    : blocked?.error === PROGRESS_LIBRARY ? t("sync_prior")
    : blocked?.error === PROGRESS_EDITION ? t("sync_edition")
    : blocked?.error;
  const trackedTitles = new Set(tracking.map((head) => head.chapter.mangaId)).size;
  return <div className={reading ? "yomi-content-surface p-3 text-sm" : "yomi-content-surface mb-5 px-4 py-3 text-sm leading-6 text-slate-300"} role="status" aria-label={t("sync_name")}>
    {status.error ? <p>{t("sync_storage")}</p> : blocked ? <p>
      <bdi>{blocked.chapter.mangaTitle}</bdi> · <bdi>{blocked.chapter.chapterName}</bdi> · {reason}
    </p> : !!operations.length && <p>{translated ? t("sync_wait", {count: operations.length}) : t("sync_name")}</p>}
    {!reading && !!tracking.length && <p>{translated ? t("sync_track", {count: trackedTitles}) : t("sync_name")}{trackerError && <> · <bdi>{trackerError}</bdi></>}</p>}
    {blocked && !status.error && !activity && translated && <ConflictActions operation={blocked} />}
    {!reading && translated && !(activity && blocked) && <>
      <button type="button" className="mt-1 font-semibold text-yomi-jade hover:underline" onClick={() => void (async () => {
        await retryBlockedProgress(backend);
        await synchronizeProgress(backend);
        await synchronizeTracking(backend, { force: true });
        await status.refetch();
      })().catch(() => status.refetch())}>{t("sync_retry")}</button>
      {tracking.some(h=>(h.trackingHoldThrough??0)>=(h.trackingDueSequence??1)) && <p>{t("sync_link")}</p>}
      {!activity && trackerError && <button type="button" className="ml-3 mt-1 font-semibold text-slate-300 underline" onClick={() => void (async () => {
        if (!await confirm({ title: t("sync_stop"), detail: t("sync_stop_detail"), confirmLabel: t("sync_stop") })) return;
        try { await dismissTracking(backend, tracking); await status.refetch(); }
        catch { notify(t("action_tracker"), "error"); }
      })()}>{t("sync_stop")}</button>}
    </>}
  </div>;
}

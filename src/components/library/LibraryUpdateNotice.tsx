import { useTranslation } from "../../hooks/useTranslation";
import { SettingsActivity } from "../settings/SettingsActivity";
import { lazy, Suspense } from "react";
import { useLibraryUpdate } from "../../hooks/useLibraryUpdate";
import { useSettingsStore } from "../../stores/useSettingsStore";
const NewChapterNotice = lazy(() => import("./NewChapterNotice"));

export function LibraryUpdateNotice() {
  const { t } = useTranslation();
  const update = useLibraryUpdate();
  const enabled = useSettingsStore((state) => state.experience.chapterNotices.enabled);
  const backend = update.backend;
  const total = Math.max(0, update.totalJobs), finished = Math.max(0, Math.min(total, update.finishedJobs));
  return <>
    {update.isRunning && <SettingsActivity><aside className="mx-5 mt-4 flex flex-wrap items-center gap-4 rounded-xl border border-white/10 bg-ink-900 px-4 py-3 text-sm text-slate-300" aria-label={t("notice_activity")}><div className="min-w-40 flex-1"><p role="status">{total ? t("lib_checking", { count: finished, total }) : t("lib_updating")}{update.skipped > 0 ? " · " + t("notice_skipped", { count: update.skipped }) : ""}</p><div role="progressbar" aria-label={t("notify_libraryProgress")} aria-valuemin={0} aria-valuemax={total || 100} aria-valuenow={total ? finished : undefined} className="mt-2 h-1 overflow-hidden rounded bg-white/10"><div className={`h-full bg-yomi-jade ${total ? "" : "animate-pulse"}`} style={{ width: total ? `${finished / total * 100}%` : "35%" }} /></div>{update.statusError && <button className="yomi-text-link mt-2 text-xs" onClick={update.retryStatus}>{t("lib_status_retry")}</button>}</div><button type="button" className="yomi-button yomi-button-secondary" aria-disabled={update.isStopping} onClick={() => { if (!update.isStopping) update.stopUpdate(); }}>{t(update.isStopping ? "lib_stopping" : "lib_stop")}</button>{update.error && <p role="alert" className="w-full text-xs text-red-400">{t("notice_stop_failed")}</p>}</aside></SettingsActivity>}
    {enabled && backend?.libraryId && !backend.isDemo && <Suspense fallback={null}><NewChapterNotice key={JSON.stringify([backend.key, backend.libraryId])} backend={backend} completed={update.completedCheck} /></Suspense>}
  </>;
}

import { useRecoveryCopy } from "../../locales/recovery/useRecoveryCopy";
import { usePreferenceCopy } from "../../locales/preferences/usePreferenceCopy";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { applyRecoveredProgress, captureDeviceRecovery, previewRecoveredProgress, recoveryBackend, removeStagedRecovery, restoreDevicePreferences, restoreDeviceRecords, selectRebuiltRecoveryLibrary, stageDeviceRecovery } from "../../api/suwayomi/deviceRecovery";
import { openRecoveryFile, type RecoveryManifest } from "../../api/suwayomi/deviceRecoveryFormat";
import { readRecoveryJob, type RecoveryJob } from "../../api/suwayomi/deviceRecoveryJournal";
import type { ProgressPatch } from "../../api/suwayomi/progressStorage";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useFeedback } from "../ui/FeedbackProvider";

export function DeviceRecoveryPanel() {
  const labels = usePreferenceCopy();
  const { copy, message, language } = useRecoveryCopy();
  function progressDescription(patch: Partial<ProgressPatch>) {
    return [
      patch.lastPageRead === undefined ? null : message("page", { number: patch.lastPageRead + 1 }),
      patch.isRead === undefined ? null : patch.isRead ? copy.read : copy.unread,
      patch.isBookmarked === undefined ? null : patch.isBookmarked ? copy.marked : copy.unmarked,
    ].filter(Boolean).join(language === "zh" || language === "ja" ? "、" : ", ");
  }
  function count(total: number, key: "notes" | "updates" | "chapters") {
    const name = { notes: "note", updates: "reading update", chapters: "saved chapter" }[key];
    const n = total.toLocaleString(language);
    return language === "en" ? n + " " + name + (total === 1 ? "" : "s") : copy[key] + " " + n;
  }
  const { confirm } = useFeedback();
  const [job, setJob] = useState<RecoveryJob>();
  const [manifest, setManifest] = useState<RecoveryManifest>();
  const [busy, setBusy] = useState(false);
  const [includePages, setIncludePages] = useState(false);
  const [includeSourceKeys, setIncludeSourceKeys] = useState(false);
  const connected = useSettingsStore((state) => !state.mockMode && state.connectionStatus === "connected");
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();

  // Reloading the staged file can replace the invoking button, even on Cancel.
  const panel = useRef<HTMLElement>(null);
  const returnTo = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (busy) return;
    const action = returnTo.current;
    returnTo.current = undefined;
    if (!action || document.activeElement !== document.body || !panel.current) return;
    const target = Array.from(panel.current.querySelectorAll<HTMLElement>("[data-recovery]"))
      .find(node => node.dataset.recovery === action && !node.matches(":disabled"));
    (target ?? panel.current.querySelector("h3"))?.focus();
  }, [busy]);

  const reload = async () => {
    const current = await readRecoveryJob();
    setJob(current);
    setManifest(undefined);
    if (current) setManifest((await openRecoveryFile(current.file)).manifest);
  };

  useEffect(() => {
    void reload().catch((error) => setFeedback({ text: error instanceof Error ? error.message : copy.unavailable, error: true }));
  }, []);

  const run = async (work: () => Promise<string | undefined>) => {
    const origin = document.activeElement;
    returnTo.current = origin instanceof HTMLElement && panel.current?.contains(origin)
      ? origin.dataset.recovery : undefined;
    setBusy(true);
    setFeedback(undefined);
    try {
      const text = await work();
      await reload();
      if (text) setFeedback({ text });
    } catch (error) {
      const text = error instanceof DOMException && error.name === "QuotaExceededError"
        ? copy.quota
        : error instanceof Error ? error.message : copy.failed;
      setFeedback({ text, error: true });
      await reload().catch(() => undefined);
    } finally { setBusy(false); }
  };

  return <section ref={panel} className="border-t border-white/10 pt-5 space-y-4" aria-labelledby="device-recovery-title">
    <div>
      <h3 id="device-recovery-title" tabIndex={-1} className="text-base font-semibold text-slate-200">{labels.deviceRecovery}</h3>
      <p className="mt-2 text-sm text-slate-400">{copy.intro}</p>
    </div>
    <label className="flex items-center gap-2 text-sm text-slate-300">
      <input type="checkbox" checked={includePages} disabled={busy} onChange={(event) => setIncludePages(event.target.checked)} /> {copy.pages}
    </label>
    <label className="flex items-start gap-2 text-sm text-slate-300">
      <input type="checkbox" checked={includeSourceKeys && connected} disabled={busy || !connected} onChange={(event) => setIncludeSourceKeys(event.target.checked)} />
      <span>{copy.keys} <small className="block text-slate-400">{copy.keyHint}</small></span>
    </label>
    <div className="flex flex-wrap gap-3">
      <button data-recovery="export" type="button" disabled={busy} className="yomi-button yomi-button-secondary" onClick={() => void run(async () => {
        const file = await captureDeviceRecovery(recoveryBackend(), includePages, includeSourceKeys && connected);
        const url = URL.createObjectURL(file), anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `yomikura-device-${new Date().toISOString().slice(0, 10)}.yomirecovery`;
        document.body.append(anchor); anchor.click(); anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
        return copy.exported;
      })}>{copy.exportFile}</button>
      {!job && <label className={`yomi-button yomi-button-secondary focus-within:outline focus-within:outline-2 focus-within:outline-offset-4 ${busy ? "opacity-50" : "cursor-pointer"}`}>
        {copy.open}
        <input data-recovery="open" type="file" aria-label={copy.open} accept=".yomirecovery,application/octet-stream" className="sr-only" disabled={busy} onChange={(event) => {
          const file = event.target.files?.[0]; event.target.value = "";
          if (file) void run(async () => { await stageDeviceRecovery(file); return copy.ready; });
        }} />
      </label>}
    </div>
    {busy && <p role="status" className="text-sm text-slate-400">{copy.busy}</p>}
    {feedback && <p role={feedback.error ? "alert" : "status"} className={`text-sm ${feedback.error ? "text-red-400" : "text-slate-300"}`}>{feedback.text}</p>}

    {job && <div className="rounded-xl border border-white/10 bg-ink-950/35 p-4 space-y-4">
      <h4 className="font-semibold text-slate-200">{copy.staged}</h4>
      {manifest && <>
        <p className="text-sm text-slate-400">{new Date(manifest.createdAt).toLocaleDateString(language)} · {count(manifest.notes.length, "notes")} · {count(manifest.progress.length, "updates")} · {count(manifest.chapters.length, "chapters")}</p>
        {job.rebuiltLibraryId && <p className="text-sm text-slate-300 break-words">{message("rebuilt", { address: job.target ?? "" })}</p>}
        <div className="flex flex-wrap gap-3">
          {!!manifest.sourceKeys?.books.length && !job.target && <button data-recovery="rebuilt" type="button" disabled={busy || !connected} className="yomi-button yomi-button-secondary" onClick={() => void run(async () => {
            const backend = recoveryBackend();
            if (!await confirm({ title: copy.chooseTitle, detail: message("chooseHint", { address: backend.serverBaseUrl }), confirmLabel: copy.use })) return;
            await selectRebuiltRecoveryLibrary(job.id, backend);
            return copy.linked;
          })}>{copy.choose}</button>}
          <button data-recovery="preferences" type="button" disabled={busy} className="yomi-button yomi-button-secondary" onClick={() => void run(async () => {
            const undo = job.preferencesApplied === true;
            if (!await confirm({ title: undo ? copy.undo : copy.prefs, detail: undo ? copy.undoHint : copy.prefsHint, confirmLabel: undo ? copy.undoConfirm : copy.prefsConfirm })) return;
            await restoreDevicePreferences(job.id, undo);
            return undo ? copy.undone : copy.applied;
          })}>{job.preferencesApplied ? copy.undo : copy.prefs}</button>
          {!!(manifest.notes.length || manifest.chapters.length) && <button data-recovery="records" type="button" disabled={busy || job.deviceRecordsRestored} className="yomi-button yomi-button-secondary" onClick={() => void run(async () => {
            const backend = recoveryBackend();
            if (!await confirm({ title: copy.restore, detail: copy.restoreHint, confirmLabel: copy.restoreConfirm })) return;
            await restoreDeviceRecords(job.id, backend);
            await useDownloadStore.getState().loadCachedChapters();
            return copy.restored;
          })}>{job.deviceRecordsRestored ? copy.restored : copy.restore}</button>}
        </div>
        {!!manifest.progress.length && <div>
          <h5 className="font-semibold text-sm text-slate-200">{copy.reviewTitle}</h5>
          <p className="mt-1 text-sm text-slate-400">{copy.reviewHint}</p>
          <ul className="mt-3 max-h-80 overflow-y-auto space-y-3">
            {manifest.progress.map(({ chapter, patch }) => {
              const applied = job.reviewedProgress?.includes(chapter.chapterId);
              return <li key={chapter.chapterId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 p-3 text-sm">
                <span className="min-w-0 break-words"><strong><bdi>{chapter.mangaTitle}</bdi></strong> · <bdi>{chapter.chapterName}</bdi> · {progressDescription(patch)}</span>
                <button data-recovery={"review-" + chapter.chapterId} type="button" aria-label={applied ? undefined : message("reviewFor", { chapter: chapter.chapterName })} disabled={busy || applied} className="yomi-button yomi-button-secondary" onClick={() => void run(async () => {
                  const backend = recoveryBackend(), reviewed = await previewRecoveredProgress(job.id, chapter.chapterId, backend);
                  if (!await confirm({ title: copy.applyTitle, detail: `${reviewed.identity.mangaTitle} · ${reviewed.identity.chapterName}. ${message("compare", { now: progressDescription(reviewed.snapshot), saved: progressDescription(patch) })}`, confirmLabel: copy.apply })) return;
                  const added = await applyRecoveredProgress(job.id, chapter.chapterId, backend, reviewed);
                  return added ? copy.approved : copy.queued;
                })}>{applied ? copy.reviewed : copy.review}</button>
              </li>;
            })}
          </ul>
        </div>}
      </>}
      <button data-recovery="remove" type="button" disabled={busy} className="yomi-text-link text-sm" onClick={() => void run(async () => {
        if (!await confirm({ title: copy.removeTitle, detail: copy.removeHint, confirmLabel: copy.remove })) return;
        await removeStagedRecovery(job.id);
        return copy.removed;
      })}>{copy.remove}</button>
    </div>}
  </section>;
}

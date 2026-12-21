import { useArchiveCopy } from "../../locales/archive/useArchiveCopy";
import { CheckCircle2, HardDrive, Trash2 } from "lucide-react";
import type { CachedChapter } from "../../api/suwayomi/offlineCache";
import type { ConfirmOptions } from "../ui/FeedbackProvider";

type OfflineSettingsPanelProps = {
  cachedChapters: CachedChapter[];
  storageUsage: number;
  storageQuota: number;
  clearAll: () => Promise<void>;
  deleteChapter: (chapter: CachedChapter) => Promise<void>;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  pendingJobs?: number;
};

function formatBytes(bytes: number, language: string) {
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const index = bytes > 0 ? Math.min(4, Math.floor(Math.log2(bytes) / 10)) : 0;
  return (bytes / 1024 ** index).toLocaleString(language, {maximumFractionDigits: 2}) + " " + sizes[index];
}

export default function OfflineSettingsPanel({
  cachedChapters,
  storageUsage,
  storageQuota,
  clearAll,
  deleteChapter,
  confirm,
  pendingJobs = 0,
}: OfflineSettingsPanelProps) {
  const { copy, message, language } = useArchiveCopy();
  const ratio = storageQuota > 0 ? Math.min(1, Math.max(0, storageUsage / storageQuota)) : 0;
  return (
    <div className="space-y-6">
      <div className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel">
        <h2 className="text-lg font-semibold text-white flex items-center gap-2">
          <HardDrive className="h-5 w-5 text-yomi-jade" />
          {copy.storage}
        </h2>
        <p className="mt-2 text-sm text-slate-400">
          {copy.estimate}
        </p>

        <div className="mt-6">
          <div className="flex justify-between items-center text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
            <span>{copy.usage}</span>
            <span>{storageUsage || storageQuota ? formatBytes(storageUsage,language) : copy.unknownUsage}{storageQuota > 0 ? ` / ${formatBytes(storageQuota,language)}` : " · "+copy.unknownLimit}</span>
          </div>
          {storageQuota > 0 && <div className="w-full bg-ink-950 rounded-full h-3.5 border border-white/5 p-0.5 overflow-hidden" role="meter" aria-label={copy.meter} aria-valuenow={ratio * 100} aria-valuemin={0} aria-valuemax={100}>
            <div
              className="bg-yomi-jade h-full rounded-full transition-[width] duration-200 ease-out"
              style={{ width: `${ratio * 100}%` }}
            />
          </div>}
          {storageQuota > 0 && <div className="flex justify-between text-xs text-slate-500 mt-1.5 font-medium">
            <span>{copy.used} · {ratio.toLocaleString(language,{style:"percent",maximumFractionDigits:2})}</span>
            <span>{copy.quota} · {formatBytes(storageQuota,language)}</span>
          </div>}
        </div>

        <div className="mt-6 border-t border-white/5 pt-5 flex justify-end">
          <button
            onClick={async () => {
              if (await confirm({ title: copy.clearTitle, detail: copy.clearBody, confirmLabel: copy.clear, danger: true })) {
                await clearAll();
              }
            }}
            disabled={cachedChapters.length === 0 && pendingJobs === 0}
            className="rounded-lg border border-red-500/30 bg-red-500/5 px-4 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/20 hover:text-red-300 transition disabled:opacity-30 disabled:pointer-events-none"
          >
            {copy.clearAction}
          </button>
        </div>
      </div>

      <div className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel">
        <h3 id="offline-copies-title" className="text-base font-semibold text-white flex items-center gap-2">
          <CheckCircle2 className="h-4.5 w-4.5 text-yomi-jade" />
          {copy.chapters} ({cachedChapters.length.toLocaleString(language)})
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          {copy.local}
        </p>

        {cachedChapters.length === 0 ? (
          <div className="mt-8 rounded-xl border border-dashed border-white/5 bg-ink-950/20 py-12 text-center text-slate-500 text-sm">
            {copy.emptyLocal}
          </div>
        ) : (
          <div className="mt-6 divide-y divide-white/5 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
            {cachedChapters.map((chapter) => (
              <div key={chapter.id} className="flex items-center justify-between py-3.5 gap-4">
                <div className="min-w-0 flex-1">
                  <h4 className="text-sm font-semibold text-slate-200 truncate" dir="auto">{chapter.mangaTitle}</h4>
                  <p className="text-xs text-slate-400 truncate mt-0.5" dir="auto">{chapter.name}</p>
                  <div className="flex flex-wrap gap-2 text-xs text-slate-500 mt-1 font-medium">
                    <span>{copy.pages} · {chapter.pageCount.toLocaleString(language)}</span>
                    <span>•</span>
                    <span>{formatBytes(chapter.totalSizeBytes,language)}</span>
                    <span>•</span>
                    <span>{copy.saved} · {new Date(chapter.cachedAt).toLocaleDateString(language)}</span>
                  </div>
                </div>
                <button
                  onClick={async () => {
                    if (await confirm({ title: copy.removeTitle, detail: (chapter.pinned ? copy.pinned+" " : "") + message("removeBody",{chapter:chapter.name}), confirmLabel: copy.remove, danger: true })) {
                      await deleteChapter(chapter);
                    }
                  }}
                  className="p-2 rounded-lg bg-white/5 text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition shrink-0"
                  data-tooltip={copy.removeAction}
                  aria-label={message("removeNamed",{chapter:chapter.name})}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

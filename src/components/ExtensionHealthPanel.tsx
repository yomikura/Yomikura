import { useSettingsStore } from "../stores/useSettingsStore";
import { useTranslation } from "../hooks/useTranslation";
import { AlertTriangle, Loader2, Puzzle } from "lucide-react";
import { useExtensionUpdates } from "../features/extensions/useExtensionUpdates";

export function ExtensionHealthPanel() {
  const { t, language } = useTranslation();
  const reveal = useSettingsStore(state => state.showNsfw);
  const { data, isLoading, isError, canCheck } = useExtensionUpdates();

  const extensions = data?.extensions?.nodes ?? [];
  if (!canCheck) {
    return (
      <p className="text-xs text-slate-400">{t("library_check_connection")}</p>
    );
  }

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-xs text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t("wait_extensions")}
      </div>
    );
  }

  if (isError || !data || data.refreshError) return <p role="status" className="text-xs text-slate-400">{t("ext_check_failed")}</p>;
  if (!extensions.some(e=>e?.isInstalled)) return <p className="text-xs text-slate-400">{t("ext_none_installed")}</p>;

  const broken = extensions.filter((e) => e?.isInstalled && e?.isObsolete);
  const outdated = extensions.filter((e) => e?.isInstalled && e?.hasUpdate);
  const unchanged = extensions.filter((e) => e?.isInstalled && !e?.isObsolete && !e?.hasUpdate);

  // A publisher can remove an entry while an update is still offered.
  // Preserve both signals and the catalog's scope, but list each package once.
  const rows = [...broken, ...outdated.filter(ext => !ext?.isObsolete)];
  return (
    <div className="space-y-3 break-words">
      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-lg border border-white/5 bg-ink-950/40 p-3">
          <p className="text-lg font-bold text-yomi-jade">{unchanged.length.toLocaleString(language)}</p>
          <p className="text-slate-400">{t("ext_no_update")}</p>
        </div>
        <div className="rounded-lg border border-white/5 bg-ink-950/40 p-3">
          <p className="text-lg font-bold text-amber-300">{outdated.length.toLocaleString(language)}</p>
          <p className="text-slate-400">{t("updates")}</p>
        </div>
        <div className="rounded-lg border border-white/5 bg-ink-950/40 p-3">
          <p className="text-lg font-bold text-red-400">{broken.length.toLocaleString(language)}</p>
          <p className="text-slate-400">{t("ext_obsolete")}</p>
        </div>
      </div>

      {rows.length > 0 && (
        <ul className="max-h-40 space-y-1 overflow-y-auto text-xs">
          {rows.slice(0, 12).map((ext) => (
            <li
              key={ext!.pkgName}
              className="flex items-center gap-2 rounded border border-white/5 bg-ink-950/30 px-2 py-1.5"
            >
              {ext?.isObsolete ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-400" />
              ) : (
                <Puzzle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
              )}
              <bdi className="min-w-0 flex-1 text-slate-300">
                {ext?.isNsfw && !reveal ? t("ext_hiddenName") : ext?.name || ext?.pkgName}
              </bdi>
              <span className="max-w-[55%] text-end text-slate-400">
                {[ext?.isObsolete && t("ext_obsolete"), ext?.hasUpdate && t("offer_available")].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      )}

    </div>
  );
}

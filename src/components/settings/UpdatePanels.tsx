import { Opening } from "../../components/ui/Waiting";
import { useTranslation } from "../../hooks/useTranslation";
import { SettingsLink } from "../SettingsLink";
import { lazy, Suspense, useState } from "react";
import { useServerRelease } from "../../hooks/useServerRelease";
import { CheckCircle2, Loader2 } from "lucide-react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { APP_RELEASE_CHANNEL, APP_VERSION } from "../../utils/appVersion";
import { useAboutCopy } from "../../locales/about/useAboutCopy";
import { useDesktopAppUpdate } from "../../hooks/useDesktopAppUpdate";
import { AppUpdateError } from "../AppUpdateError";

const ReleaseReview=lazy(()=>import("../ReleaseReview"));
export function TauriUpdaterRow() {
  const {t}=useTranslation();
  const {copy, message} = useAboutCopy();
  const {update:updateInfo,error,block,checked,checking,installing,refresh,install,progress}=useDesktopAppUpdate();
  const [review,show]=useState<typeof updateInfo>(null);
  const percent=progress?.total && !progress.finished ? Math.min(100,Math.floor(progress.loaded/progress.total*100)) : null;
  return (
    <div className="rounded-xl border border-white/5 bg-ink-950/40 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-200">{copy.updates}</h3>
          <p className="text-xs text-slate-500 mt-1">{copy.stableOnly}{APP_RELEASE_CHANNEL === "preview" && <> <a className="text-yomi-jade underline" href="https://github.com/Yumekaz/Yomikura/releases" target="_blank" rel="noreferrer">{copy.previews}</a>.</>}</p>
        </div>
        <button onClick={() => { if (!checking && !installing) void refresh(); }} aria-disabled={checking || installing} aria-busy={checking} className="flex items-center gap-1.5 rounded-lg bg-yomi-jade/10 border border-yomi-jade/20 hover:bg-yomi-jade/20 px-3 py-1.5 text-xs font-semibold text-yomi-jade transition disabled:opacity-50">
          {checking ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /><span>{copy.checking}</span></> : <span>{copy.checkApp}</span>}
        </button>
      </div>
      {error && <AppUpdateError error={error} />}
      {checked && !checking && !updateInfo && !error && <p className="text-xs text-yomi-jade flex items-center gap-1.5 font-semibold" role="status"><CheckCircle2 className="h-4 w-4" />{message("current", {version:APP_VERSION})}</p>}
      {block && <p className="text-xs text-slate-300" role="status">{block === "restore" ? copy.restore : copy.maintenance} {block === "restore" && <SettingsLink to="/settings/backup">{copy.backups}</SettingsLink>}</p>}
      {updateInfo && <div className="rounded-lg border border-white/5 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-200">{message("available", {version:updateInfo.version})}</span>
          <button className="yomi-text-link text-sm" type="button" aria-haspopup="dialog" onClick={()=>show(updateInfo)}>{t("offer_new")}</button>
        </div>
        {review===updateInfo && <Suspense fallback={<Opening message="offer_new" close={()=>show(null)}/>}><ReleaseReview close={()=>show(null)}/></Suspense>}
        <button onClick={() => void install()} disabled={installing} className="w-full flex items-center justify-center gap-2 rounded-lg bg-yomi-jade py-2 px-4 text-xs font-bold text-ink-950 hover:bg-yomi-jade/90 transition disabled:opacity-50">
          {installing ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /><span>{percent!==null ? message("download", {percent}) : progress?.finished ? t("offer_busy") : t("offer_preparing")}</span></> : <span>{copy.install}</span>}
        </button>
      </div>}
    </div>
  );
}

export function SuwayomiServerUpdaterRow() {
  const {copy, message} = useAboutCopy();
  const { serverBaseUrl, mockMode } = useSettingsStore();
  const { connected, managed, running, latestVersion, checking, runtime, release, hasUpdate, runningPreview } = useServerRelease();

  return <div className="flex flex-col gap-3 rounded-xl border border-white/5 bg-ink-950/30 p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 className="font-semibold text-sm text-slate-200">{copy.server}</h3>
        <p className="text-xs text-slate-400 mt-1" dir="auto">
          {mockMode ? copy.demo : <>
            {message("running", {version: running?.version ?? (runtime.isFetching ? copy.checking : copy.unknown)})}
            {!managed && <> · {message("latest", {version: latestVersion ?? (release.isFetching ? copy.checking : copy.unknown)})}</>}
          </>}
        </p>
      </div>
      {connected && <button onClick={() => {
        if (checking) return;
        if (serverBaseUrl) void runtime.refetch();
        if (!managed) void release.refetch();
      }} aria-disabled={checking} aria-busy={checking} className="yomi-button yomi-button-secondary">
        {checking ? copy.checking : copy.check}
      </button>}
    </div>
    {managed && <p className="text-xs text-slate-400">{copy.managed}</p>}
    {!mockMode && !connected && <SettingsLink className="yomi-text-link text-xs" to="/settings/connection">{copy.reconnect}</SettingsLink>}
    {!mockMode && running && <p className="text-xs text-slate-400" role="status">{running.platform
      ? <>{copy.platform} · <bdi>{running.platform.os.name}</bdi> · Java <bdi>{running.platform.jvm.javaVersion}</bdi></>
      : copy.older}</p>}
    {hasUpdate && latestVersion && !managed && <div role="status" aria-label={copy.serverOffer} className="rounded-lg border border-white/10 bg-ink-900 p-4 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-sm text-slate-200 font-semibold">{message("release", {version:latestVersion})}</p>
        <p className="mt-1 text-xs text-slate-400 leading-6">{copy.advice}</p>
      </div>
      <a href="https://github.com/Suwayomi/Suwayomi-Server/releases/latest" target="_blank" rel="noopener noreferrer" className="yomi-button yomi-button-secondary shrink-0">{copy.view}</a>
    </div>}
    {runningPreview && !managed && <p className="text-xs text-amber-300">{copy.newer}</p>}
    {connected && runtime.isError && <p className="text-xs text-red-400" role="alert">{copy.runtimeError} <SettingsLink to="/settings/connection" className="yomi-text-link">{copy.connection}</SettingsLink></p>}
    {connected && !managed && release.isError && <p className="text-xs text-red-400" role="alert">{copy.latestError}</p>}
  </div>;
}

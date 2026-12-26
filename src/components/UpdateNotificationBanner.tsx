import { Opening } from "../components/ui/Waiting";
import { useTranslation } from "../hooks/useTranslation";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Sparkles, X, Server } from "lucide-react";
import { isTauri } from "../stores/useSettingsStore";
import { APP_VERSION } from "../utils/appVersion";
import { useServerRelease } from "../hooks/useServerRelease";
import { useDesktopAppUpdate } from "../hooks/useDesktopAppUpdate";
import { AppUpdateError } from "./AppUpdateError";

const ReleaseReview=lazy(()=>import("./ReleaseReview"));
export function UpdateNotificationBanner() {
  const {t}=useTranslation();
  const {scope,managed,latestVersion,hasUpdate} = useServerRelease();
  const { update: appUpdate, error, block, installing, refresh, deferred } = useDesktopAppUpdate();
  const [hiddenRelease, hideRelease] = useState("");
  const serverUpdate = !managed && hasUpdate && hiddenRelease !== scope ? latestVersion : undefined;
  const [hiddenOffer, setHiddenOffer] = useState<typeof appUpdate | typeof error>();
  const [review,show]=useState<typeof appUpdate>(null);
  const dismissed = !installing && (deferred || !!hiddenOffer && hiddenOffer === (error ?? appUpdate));
  useEffect(() => {
    const onUpdateCheck = () => {
      setHiddenOffer(undefined);
      if (isTauri()) void refresh(true);
    };

    if (isTauri()) void refresh();
    window.addEventListener("yomikura-check-updates", onUpdateCheck);
    return () => window.removeEventListener("yomikura-check-updates", onUpdateCheck);
  }, [refresh]);

  if (!serverUpdate && (dismissed || (!appUpdate && !error))) return null;

  return <>
    {review === appUpdate && appUpdate && !dismissed && <Suspense fallback={<Opening message="offer_new" close={()=>show(null)}/>}>
      <ReleaseReview close={()=>show(null)}/>
    </Suspense>}
    <div
      className="mx-auto mb-3 flex max-w-3xl flex-col gap-2 rounded-xl border border-yomi-jade/25 bg-yomi-jade/10 px-4 py-3 text-xs text-yomi-mint backdrop-blur-md"
      role="status"
      aria-live="polite"
    >
      {!dismissed && (appUpdate || error) && (
        <div className="flex items-center justify-between gap-3">
          {appUpdate ? <span>{t("offer_available")} · Yomikura v{APP_VERSION} → <strong>v{appUpdate.version}</strong></span> : <span>{t("room_updates")}</span>}
          <div className="flex items-center gap-2">
            {appUpdate ? <button
              type="button"
              onClick={() => show(appUpdate)}
              aria-haspopup="dialog"
              className="yomi-button yomi-button-primary"
            >
              <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
              {installing ? t("offer_progress") : t("offer_open")}
            </button> : <button type="button" className="underline" onClick={() => void refresh()}>{t("room_retry_check")}</button>}
            <button type="button" disabled={installing} onClick={() => setHiddenOffer(error ?? appUpdate)} aria-label={t("room_dismiss")} className="yomi-icon-button">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
      {!dismissed && block && <p>{t(block==="restore"?"room_restore":"room_maintenance")} {block === "restore" && <Link className="underline" to="/settings/backup">{t("room_backups")}</Link>}</p>}
      {!dismissed && error && <AppUpdateError error={error} />}
      {serverUpdate && (
        <div className="flex items-center justify-between gap-3 border-t border-yomi-jade/15 pt-2">
          <span className="min-w-0">
            <Server aria-hidden="true" className="mr-1 inline h-3.5 w-3.5" />
            Suwayomi Server <strong>v{serverUpdate}</strong> {t("room_available")}
          </span>
          <div className="flex items-center gap-2">
            <a
              href="https://github.com/Suwayomi/Suwayomi-Server/releases/latest"
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-yomi-jade/30 px-3 py-1 font-semibold hover:bg-yomi-jade/15"
            >
              {t("room_release")}
            </a>
            <button type="button" aria-label={t("room_dismiss_server")} className="p-2" onClick={()=>hideRelease(scope)}>
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  </>;
}

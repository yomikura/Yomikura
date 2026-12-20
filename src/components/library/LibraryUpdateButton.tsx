import { useTranslation } from "../../hooks/useTranslation";
import { useQuery } from "@tanstack/react-query";
import { Loader2, RefreshCw } from "lucide-react";
import { useMemo } from "react";
import { createGraphqlClient } from "../../api/graphql/client";
import { useLibraryUpdate } from "../../hooks/useLibraryUpdate";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";

export function LibraryUpdateButton({ showLastCheck = false, compact = false, primary = false, global = false }: {
  global?: boolean; showLastCheck?: boolean; compact?: boolean; primary?: boolean;
}) {
  const {t,language} = useTranslation();
  const backend = useProgressBackend();
  const { isRunning, isStarting, isStopping, finishedJobs, totalJobs, startedAt, startUpdate, canUpdate, stopUpdate, error, statusError, retryStatus, statusLoading } =
    useLibraryUpdate();

  const sdk = useMemo(() => {
    return backend ? createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live") : undefined;
  }, [backend]);

  const { data: settingsData } = useQuery({
    queryKey: ["server-settings", backend?.key, backend?.libraryId],
    queryFn: () => sdk!.GetServerSettings(),
    enabled: !!backend,
    staleTime: 300_000,
  });

  const intervalHours = settingsData?.settings?.globalUpdateInterval ?? 0;
  const intervalLabel = intervalHours>0 ? new Intl.NumberFormat(language,{
    style:"unit", unit:intervalHours<1?"minute":"hour",unitDisplay:"long",
  }).format(intervalHours<1?Math.round(intervalHours*60):intervalHours) : "";

  const label = isRunning
    ? totalJobs > 0
      ? t("lib_checking",{count:finishedJobs,total:totalJobs})
      : t("lib_updating")
    : isStarting ? t("lib_requesting") : statusLoading ? t("lib_checking_status") : global ? t("lib_check_all") : t("check_arrivals");

  const title = t("check_chapters") + (intervalLabel ? " "+t("lib_interval",{time:intervalLabel}) : "");

  return (
    <div className="flex flex-wrap items-center gap-2"><button
      type="button"
      onClick={() => startUpdate()}
      disabled={!canUpdate}
      data-tooltip={title}
      aria-label={label}
      className={primary ? "yomi-button yomi-button-primary shrink-0 disabled:opacity-50"
        : "yomi-button yomi-button-secondary"}
    >
      {isRunning || isStarting ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-yomi-jade" />
      ) : (
        <RefreshCw className="h-3.5 w-3.5" />
      )}
      {(!compact || isStarting || isRunning) && <span>{label}</span>}
    </button>{isRunning && <button type="button" className="yomi-button yomi-button-secondary" disabled={isStopping} onClick={stopUpdate}>{isStopping ? t("lib_stopping") : t("lib_stop")}</button>}
    {statusError && <button type="button" className="yomi-text-link text-xs" onClick={retryStatus}>{t("lib_status_retry")}</button>}
    {error && <span className="text-xs text-red-400" role="alert">{t("lib_refresh_error")}</span>}
    {showLastCheck && startedAt && <p className="!my-0 text-xs text-slate-400" role="status">
      {t("lib_last")}{" "}<time dateTime={new Date(startedAt).toISOString()}>{new Date(startedAt).toLocaleString(language)}</time>
    </p>}</div>
  );
}

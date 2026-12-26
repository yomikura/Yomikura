import { useDeviceCopy } from "../../locales/device/useDeviceCopy";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { readStartupAttempts, startupOutcomeLabel, type SupportStage } from "../../api/suwayomi/supportReport";
import SupportReport from "./SupportReport";

export default function StartupAttempts({ dataPath, stage = "startup" }: { dataPath: string; stage?: SupportStage }) {
  const { t, language, copy } = useDeviceCopy();
  const duration = new Intl.NumberFormat(language, {
    style: "unit", unit: "second", maximumFractionDigits: 1,
  });
  const [open, setOpen] = useState(false);
  const attempts = useQuery({
    queryKey: ["managed startup attempts", dataPath],
    queryFn: () => readStartupAttempts(dataPath),
    enabled: open && !!dataPath,
    gcTime: 0,
    retry: false,
  });
  return <details className="yomi-error-details" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{t("welcome_diagnostics")}</summary>
    {attempts.isFetching && !attempts.data && <p role="status">{copy.startup_reading}</p>}
    {attempts.isError && !attempts.isFetching && <p role="status">{copy.startup_error}</p>}
    {!attempts.isError && attempts.data?.length ? <ul className="mt-2 space-y-2 break-words text-xs">
      {attempts.data.map((attempt, index) => <li key={attempt.id}>
        <strong>{index === 0 ? copy.startup_latest : copy.startup_previous} · {startupOutcomeLabel(attempt.outcome) ? copy[`startup_${attempt.outcome}`] : copy.startup_unknown}</strong>
        <div>{new Date(attempt.startedAt).toLocaleString(language)} · {duration.format(attempt.elapsedMs / 1000)} · {copy.startup_port} <bdi>{attempt.port}</bdi></div>
        <div><bdi>{attempt.runtime}</bdi> · Java <bdi>{attempt.java.join(".")}</bdi>{attempt.exitCode != null && <> · {copy.startup_exit} <bdi>{attempt.exitCode}</bdi></>}</div>
      </li>)}
    </ul> : attempts.isSuccess && <p>{copy.startup_empty}</p>}
    {open && <SupportReport stage={stage} dataPath={dataPath} />}
  </details>;
}

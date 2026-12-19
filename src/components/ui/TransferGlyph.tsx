import type { CSSProperties } from "react";
import type { DownloadProgress } from "../../stores/useDownloadStore";
import "./transferGlyph.css";

type Phase = "ready" | "queued" | "active" | "paused" | "waiting" | "failed" | "saved";
type Props = { phase?: Phase; job?: DownloadProgress; fraction?: number; cancel?: boolean };

const symbols: Record<Phase, string> = {
  ready: "M12 6v11m-4-4 4 4 4-4",
  queued: "M12 6v6l3 2",
  active: "M12 7v10m-4-4 4 4 4-4",
  paused: "M10 8v8m4-8v8",
  waiting: "M6 10q6-6 12 0m-9 3q3-3 6 0m-3 3v.4",
  failed: "M7 11a5 5 0 1 1 1 5m-1-9v4h4",
  saved: "M7 12l3 3 7-7",
};

export function transferPhase(job: DownloadProgress): Phase {
  if (job.pausing || job.userPaused) return "paused";
  if (job.status === "error") return "failed";
  if (job.waitingForNetwork) return "waiting";
  return job.status === "queued" ? "queued" : "active";
}

// Completion belongs to the saved record. Even a full page count may still be committing.
export function TransferGlyph({ job, phase = job ? transferPhase(job) : "ready", fraction, cancel }: Props) {
  const value = job?.total ? job.progress / job.total : fraction;
  const measured = phase !== "ready" && phase !== "saved" && value != null && Number.isFinite(value) && value > 0;
  const amount = measured ? Math.min(1, value) : 0;
  const busy = phase === "active" || phase === "queued";
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="transfer" data-phase={phase}
    data-motion={busy ? (phase === "active" && measured ? "wave" : "orbit") : undefined}
    style={measured ? { "--sweep": amount + "turn" } as CSSProperties : undefined}>
    <circle cx="12" cy="12" r="10" pathLength="1" strokeDasharray={
      phase === "saved" || phase === "ready" ? undefined : (measured ? amount : busy ? .25 : 0) + " 1"} />
    {phase === "active" && measured && <g className="transfer-wave">
      <path d="M12 2Q14 0 16 2.5T21.5 8Q24 10 22 12T21.5 16Q20 20 16 21.5T12 22Q10 24 8 21.5T2.5 16Q0 14 2 12T2.5 8Q4 4 8 2.5T12 2Z" />
    </g>}
    <path className="transfer-symbol" d={symbols[phase]} />
    {cancel && <path className="transfer-cancel" d="m9 9 6 6m0-6-6 6" />}
  </svg>;
}

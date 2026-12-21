import { useEffect, useId, useState } from "react";
import { SettingsLink } from "../SettingsLink";
import { useTranslation } from "../../hooks/useTranslation";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useSettingsStore, type ConnectionStatus } from "../../stores/useSettingsStore";
import "./lookout.css";

type Pose = "connected" | "checking" | "reconnecting" | "disconnected" | "restored";

// A routine probe is not a recovery. Remember an interruption through any
// number of failed checks, but only while observing this particular library.
export function connectionPose(status: ConnectionStatus, previous?: Pose, failed = false): Pose {
  const interrupted = failed || previous === "reconnecting";
  if (status === "testing") return interrupted ? "reconnecting" : "checking";
  if (status === "connected") return interrupted ? "restored" : "connected";
  return "disconnected";
}

export function useLookout() {
  const { connectionStatus, activeProfileId, mockMode, showReadingSpirit, experience } = useSettingsStore();
  const backend = useProgressBackend();
  const visible = showReadingSpirit && !experience.incognito && !mockMode;
  const [seen, setSeen] = useState(() => ({
    backend, activeProfileId, visible, connectionStatus, pose: connectionPose(connectionStatus),
  }));
  const changed = seen.backend !== backend || seen.activeProfileId !== activeProfileId || seen.visible !== visible;
  if (changed || seen.connectionStatus !== connectionStatus) {
    setSeen({ backend, activeProfileId, visible, connectionStatus,
      pose: connectionPose(connectionStatus, changed ? undefined : seen.pose, !changed && seen.connectionStatus === "error") });
  }
  useEffect(() => {
    if (seen.pose !== "restored") return;
    const id = window.setTimeout(() => setSeen(current =>
      current === seen ? { ...current, pose: "connected" } : current), 600);
    return () => window.clearTimeout(id);
  }, [seen]);
  return { pose: seen.pose, visible };
}

export function Lookout({ pose, visible }: ReturnType<typeof useLookout>) {
  const awake = pose === "connected" || pose === "restored";
  return <span className="lookout" aria-hidden="true" data-pose={pose}>
    {visible && <svg className="lookout-spirit" viewBox="0 0 24 24" width="24" height="24" focusable="false">
      <path className="lookout-tail" fill="var(--scarf)" d="M14 18Q18 18 20 16Q22 14 24 15L22 17L24 18Q21 18 19 20Q16 22 14 20Z"/>
      <g className="lookout-head">
        <path d="M4 10Q1.7 6 2.4 2Q6 3 9.1 6.6Q12 5.6 15 6.6Q18 3 21.6 2Q22 6 20 10Q22 13 21.5 15L20 14.7Q19.4 18 12 19.8Q5 18 4 14.7L2.5 15Q2 13 4 10Z"
          fill="#21181a" stroke="var(--fur)" strokeWidth="1.28" strokeLinejoin="round"/>
        <path fill="var(--scarf)" d="M4 4.5Q5.8 5.4 7 7.4L5.2 8.6Z M20 4.5Q18.2 5.4 17 7.4L18.8 8.6Z"/>
        <g className="lookout-face" fill="var(--eyes)">
          {awake ? <path d="M6.2 11Q10 11 10 14.6Q6.7 14.8 6.2 11M17.8 11Q14 11 14 14.6Q17.3 14.8 17.8 11"/> :
            pose === "disconnected" ?
              <path d="M6 13q2 2 4 .2m4 0q2 1.8 4-.2" stroke="var(--eyes)" strokeWidth="1.1" strokeLinecap="round" fill="none"/> :
              <><ellipse cx="8.3" cy="12.8" rx="1.35" ry="1.9"/><ellipse cx="15.6" cy="12.8" rx="1.35" ry="1.9"/></>}
        </g>
      </g>
      <path fill="var(--scarf)" d="M5 17Q11 20 18 17L18.8 19.7Q12 23.5 5.5 20Z"/>
      <path d="M6 17.9Q12 20.7 17.8 17.8" stroke="var(--lookout-accent)" fill="none" strokeWidth=".9" strokeLinecap="round"/>
    </svg>}
    <svg className="lookout-plain" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" focusable="false">
      {awake ? <path d="m5 12 5 5 9-10"/> : pose==="disconnected" ? <path d="m6 6 12 12M6 18 18 6"/> :
        <path d="M12 5v7l4 2M4 12a8 8 0 1 0 16 0 8 8 0 0 0-16 0"/>}
    </svg>
  </span>;
}

// Keep frequent status labels short enough for the 172px toolbar control.
const labels: Record<string, [string, string, string, string]> = {
  en: ["Connected", "Checking…", "Reconnecting…", "Reconnect"],
  de: ["Verbunden", "Prüfen…", "Verbinden…", "Verbinden"],
  es: ["Conectado", "Verificando…", "Reconectando…", "Reconectar"],
  fr: ["Connecté", "Vérification…", "Reconnexion…", "Reconnecter"],
  it: ["Connesso", "Verifica…", "Riconnessione…", "Riconnetti"],
  pt: ["Conectado", "Verificando…", "Reconectando…", "Reconectar"],
  ru: ["Подключено", "Проверка…", "Подключение…", "Подключить"],
  ja: ["接続済み", "確認中…", "再接続中…", "再接続"],
  ko: ["연결됨", "확인 중…", "다시 연결 중…", "다시 연결"],
  zh: ["已连接", "检查中…", "正在重新连接…", "重新连接"],
};

export function connectionLabel(pose: Pose, language: string) {
  const choices = labels[language] ?? labels.en;
  return choices[pose === "checking" ? 1 : pose === "reconnecting" ? 2 : pose === "disconnected" ? 3 : 0];
}

export function ConnectionLink({ managed }: { managed: boolean }) {
  const { t, language } = useTranslation();
  const description = useId();
  const state = useLookout();
  const { pose } = state;
  const label = pose === "connected" || pose === "restored"
    ? t(managed ? "on_device" : "connection") : connectionLabel(pose, language);
  const status = pose === "disconnected" ? t("reading_offline") :
    pose === "connected" || pose === "restored" ? t("setup_connected") : label;
  return <SettingsLink className="shelf-location" to="/settings/connection"
    data-managed={managed || undefined} aria-label={label} aria-describedby={description} data-tooltip={t("connection_settings")}>
    <Lookout {...state}/>
    <span className="lookout-label">{label}</span>
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3">
      <path d="M3 11l8-8M4 3h7v7"/>
    </svg>
    <span className="sr-only" id={description}>{status} · {t("connection_settings")}</span>
  </SettingsLink>;
}

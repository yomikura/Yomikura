import { useTranslation } from "../../hooks/useTranslation";
import { Lookout, connectionLabel, useLookout } from "../spirit/Lookout";
type Props = { connectionStatus: "connected" | "testing" | "error" | "disconnected"; mockMode?: boolean };

export function SettingsStatusPanel({ connectionStatus, mockMode = false }: Props) {
  const { t, language } = useTranslation();
  const state = useLookout();
  const label = mockMode ? t("shell_demo") : state.pose === "disconnected" ? t("reading_offline") : connectionLabel(state.pose, language);
  const tone = mockMode ? "bg-violet-500/10 text-violet-300" : connectionStatus === "connected" ? "bg-yomi-jade/10 text-yomi-jade" : connectionStatus === "error" ? "bg-red-500/10 text-red-400" : connectionStatus === "testing" ? "bg-blue-500/10 text-blue-400" : "bg-slate-500/10 text-slate-400";
  return (
    <div className="yomi-settings-status" role="status" aria-label={t("connection") + " · " + label}>
      <div className="yomi-settings-status-title">{!mockMode && <Lookout {...state}/>}<span>{t("connection")}</span></div>
      <div className="yomi-settings-status-item"><strong className={`rounded-full px-2 py-0.5 ${tone}`}>{label}</strong></div>
    </div>
  );
}

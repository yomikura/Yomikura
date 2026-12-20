import { useTranslation } from "../hooks/useTranslation";
import { EyeOff } from "lucide-react";
import { useSettingsStore } from "../stores/useSettingsStore";

export function IncognitoSwitch() {
  const {t}=useTranslation();
  const enabled = useSettingsStore((state) => state.experience.incognito);
  const updateExperience = useSettingsStore((state) => state.updateExperience);
  return (
    <button type="button" role="switch" aria-checked={enabled} aria-label={t("shell_private_read")} data-tooltip="" data-tooltip-side="right"
      className="yomi-incognito-switch" onClick={() => updateExperience((current) => ({ incognito: !current.incognito }))}>
      <EyeOff aria-hidden="true" />
      <span className="yomi-incognito-label">{t("shell_private")}</span>
      <span className="yomi-incognito-track" aria-hidden="true" />
    </button>
  );
}

export function IncognitoBanner() {
  const {t,language}=useTranslation();
  const enabled = useSettingsStore((state) => state.experience.incognito);
  const updateExperience = useSettingsStore((state) => state.updateExperience);
  if (!enabled) return null;
  return (
    <div className="yomi-incognito-banner">
      <EyeOff aria-hidden="true" />
      <p role="status">{language==="en"?"Incognito reading is on. New progress, history, and automatic tracking are paused.":t("reader_incognito")}</p>
      <button type="button" aria-label={t("shell_private_off")} onClick={() => {
        updateExperience({ incognito: false });
        const switchControl = document.querySelector<HTMLButtonElement>(".yomi-sidebar .yomi-incognito-switch");
        const focusTarget = switchControl?.getClientRects().length ? switchControl : document.getElementById("main-content");
        focusTarget?.focus({ preventScroll: true });
      }}>{t("notify_disable")}</button>
    </div>
  );
}

import { useTranslation } from "../hooks/useTranslation";
import { SettingsLink } from "./SettingsLink";
import { useSettingsStore } from "../stores/useSettingsStore";

export function ReadingModeNotice() {
  const { t } = useTranslation();
  const downloadedOnly = useSettingsStore((state) => state.experience.downloadedOnly);
  const updateExperience = useSettingsStore((state) => state.updateExperience);
  if (!downloadedOnly) return null;
  return (
    <div className="yomi-reading-mode-notice">
      <p role="status">{t("onlyDownloads")}</p>
      <div>
        <button type="button" className="yomi-text-link" onClick={event => {
          const main = event.currentTarget.closest("main");
          updateExperience({ downloadedOnly: false });
          main?.focus({ preventScroll: true });
        }}>{t("showAllBooks")}</button>
        <SettingsLink to="/settings/privacy">{t("privacy")}</SettingsLink>
      </div>
    </div>
  );
}

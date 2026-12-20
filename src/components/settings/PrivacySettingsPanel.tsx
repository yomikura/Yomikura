import { usePrivacyCopy } from "../../locales/privacy/usePrivacyCopy";
import { usePreferenceCopy } from "../../locales/preferences/usePreferenceCopy";
import { useTranslation } from "../../hooks/useTranslation";
import { PrivacyToggle } from "./PrivacyToggle";
import { trackerPolicy, trackingKey } from "../../api/suwayomi/trackingPolicy";
import { SettingsLink } from "../SettingsLink";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { synchronizeTracking } from "../../api/suwayomi/trackingSync";
import { DesktopSettingsPanel } from "./DesktopSettingsPanel";

export function PrivacySettingsPanel() {
  const copy = usePrivacyCopy();
  const labels = usePreferenceCopy();
  const { t } = useTranslation();
  const { experience, updateExperience } = useSettingsStore(), backend = useProgressBackend();
  const profile=useSettingsStore(s=>s.activeProfileId);
  const policy=backend ? trackerPolicy(backend,{activeProfileId:profile,experience}) : {automaticProgress:true,manualProgress:false};
  const setTracking=(field:"automaticProgress"|"manualProgress",enabled:boolean)=>{
    if(!backend)return;
    updateExperience(current=>({trackingPolicies:{...current.trackingPolicies,
      [trackingKey(backend,profile)]:{...trackerPolicy(backend,{activeProfileId:profile,experience:current}),[field]:enabled}}}));
    if(enabled)void synchronizeTracking(backend).catch(()=>undefined);
  };
  return <div className="space-y-6">
    <section className="yomi-reader-preferences" aria-labelledby="reading-privacy-title">
      <h2 id="reading-privacy-title">{copy.privacyTitle}</h2>
      <PrivacyToggle id="privacy-incognito" label={t("shell_private_read")} hint={copy.privateHint}
        checked={experience.incognito} onChange={incognito => updateExperience({ incognito })} />
      <PrivacyToggle id="privacy-downloads-only" label={t("onlyDownloads")} hint={copy.onlyDownloadsHint}
        checked={experience.downloadedOnly} onChange={downloadedOnly => updateExperience({ downloadedOnly })} />
      <PrivacyToggle id="privacy-curtain" label={labels.curtain} hint={copy.curtainHint}
        checked={experience.privacyCurtain} onChange={privacyCurtain => updateExperience({ privacyCurtain })} />
    </section>
    <section className="yomi-reader-preferences" aria-labelledby="tracking-policy-title">
      <h2 id="tracking-policy-title">{copy.trackingTitle}</h2>
      <p>{copy.trackingScope}</p>
      <PrivacyToggle id="tracking-auto" label={labels.trackingAuto} hint={copy.trackingAutoHint}
        checked={policy.automaticProgress} disabled={!backend} onChange={value => setTracking("automaticProgress", value)} />
      <PrivacyToggle id="tracking-manual" label={labels.trackingManual} hint={copy.trackingManualHint}
        checked={policy.manualProgress} disabled={!backend || !backend.libraryId || backend.isDemo}
        onChange={value => setTracking("manualProgress", value)} />
      <p className="!mt-4 text-xs">{experience.incognito ? copy.trackingPaused : copy.editionHint} <SettingsLink to="/settings/advanced">{copy.accounts}</SettingsLink></p>
    </section>
    <DesktopSettingsPanel copy={copy} title={labels.desktopTitle} />
    <section className="yomi-reader-preferences">
      <h2>{copy.privacyData}</h2>
      <p>{copy.privacyDetail}</p>
    </section>
  </div>;
}

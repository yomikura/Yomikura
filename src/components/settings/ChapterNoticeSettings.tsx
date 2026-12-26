import {useSyncExternalStore} from "react";
import {parseChoices,snapshot,subscribe} from "../../notifications/noticeModel";
import { useTranslation } from "../../hooks/useTranslation";
import type { ChapterNoticePreferences } from "../../stores/chapterNoticePreferences";
import { useSettingsStore } from "../../stores/useSettingsStore";

export default function ChapterNoticeSettings() {
  const system = parseChoices(useSyncExternalStore(subscribe,snapshot)).enabled;
  const { t } = useTranslation();
  const { experience: { chapterNotices: value }, updateExperience } = useSettingsStore();
  const change = (patch: Partial<ChapterNoticePreferences>) => updateExperience((current) => ({ chapterNotices: { ...current.chapterNotices, ...patch } }));
  return <section className="yomi-reader-preferences" aria-labelledby="chapter-notice-title">
    <h2 id="chapter-notice-title">{t("notice_title")}</h2>
    <p>{t("notice_hint",{updates:t("updates"),filters:t("feed_filters")})}</p>
    <label className="yomi-preference-toggle"><span><strong>{t("notice_enable")}</strong></span><input type="checkbox" checked={value.enabled} onChange={(event) => change({ enabled: event.target.checked })} /></label>
    <label className="yomi-preference-toggle">
      <span><strong>{t("unread_badge")}</strong><small>{t("unread_badge_hint")}</small></span>
      <input type="checkbox" checked={value.showBadge} onChange={(event) => change({ showBadge: event.target.checked })} />
    </label>
    {(value.enabled || value.showBadge) && <>
      {!system && <><div className="yomi-preference-grid mt-3">
        <label className="yomi-preference-choice">{t("notify_from")}<input className="yomi-field" type="time" value={value.quietFrom} onChange={(event) => change({ quietFrom: event.target.value })} /></label>
        <label className="yomi-preference-choice">{t("notify_until")}<input className="yomi-field" type="time" value={value.quietUntil} onChange={(event) => change({ quietUntil: event.target.value })} /></label>
      </div>
      <p className="mt-2 text-xs">{t("notify_hours")}</p></>}
      <label className="yomi-preference-toggle"><span><strong>{t("notice_saver")}</strong><small>{t("notice_saver_hint")}</small></span><input type="checkbox" checked={value.respectDataSaver} onChange={(event) => change({ respectDataSaver: event.target.checked })} /></label>
    </>}
  </section>;
}

import {usePreferenceCopy,interpolate} from "../../locales/preferences/usePreferenceCopy";
import { useTranslation } from "../../hooks/useTranslation";
import type { ReaderPreference } from "./settingsSearchIndex";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import type { ReaderExperience } from "../../stores/readerExperience";
import { ThemedSelect } from "../ui/ThemedSelect";
import { useId } from "react";
import { ReaderExportPreferences } from "./ReaderExportPreferences";

export function ReaderExperiencePanel() {
  const { t } = useTranslation();
  const p=usePreferenceCopy();
  const { experience, updateExperience, cropBorders, setCropBorders } = useSettingsStore(); const value = experience.reader;
  const id = useId();
  const patch = (next: Partial<ReaderExperience>) => updateExperience((current) => ({ reader: { ...current.reader, ...next } }));
  const toggle = (key: ReaderPreference, detail?: string) => <label className="yomi-preference-toggle" key={key}><span><strong>{p[key]}</strong>{detail && <small id={`${id}-${key}`}>{detail}</small>}</span><input id={"read-"+key} aria-label={p[key]} aria-describedby={detail ? `${id}-${key}` : undefined} type="checkbox" checked={value[key] === true} onChange={(event) => patch({ [key]: event.target.checked })} /></label>;
  const choice = (key: ReaderPreference, options: [string | number, string][]) => <label className="yomi-preference-choice" key={key}><span>{p[key]}</span><ThemedSelect id={"read-"+key} aria-label={p[key]} value={value[key] as string | number} onValueChange={(next) => patch({ [key]: typeof value[key] === "number" ? Number(next) : next })}>{options.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</ThemedSelect></label>;
  const swipe: [string,string][] = [["read",p.read],["bookmark",p.bookmark],["select",p.select],["off",p.disabled]];
  return <>
    <section className="yomi-reader-preferences" aria-labelledby="reading-display-title"><h2 id="reading-display-title">{t("prefs_display")}</h2><div className="yomi-preference-grid">{choice("background", [["black", p.black], ["gray", p.gray], ["paper", p.paper], ["theme", p.theme]])}{choice("rotation", [[0, p.original], [90, p.clockwise], [180, "180°"], [270, p.counter]])}</div><label className="yomi-preference-toggle"><span><strong>{p.crop}</strong><small>{t("reader_crop_hint")}</small></span><input type="checkbox" id="reader-crop-borders" checked={cropBorders} onChange={(event) => setCropBorders(event.target.checked)} /></label>{toggle("showPageNumber",p.numberHint)}{toggle("keepAwake",p.awakeHint)}{isTauri() && toggle("autoFullscreen")}{toggle("startHidden", p.hiddenHint)}{toggle("showReadingMode")}{toggle("showTapZones")}</section>
    <section className="yomi-reader-preferences" aria-labelledby="chapter-continuation-title"><h2 id="chapter-continuation-title">{t("prefs_continuation")}</h2><p>{p.continueHint}</p>{toggle("skipRead")}{toggle("skipFiltered",p.filterHint)}{toggle("skipDuplicates", p.duplicatesHint)}{toggle("pauseBetweenChapters",p.pauseHint)}</section>
    <section className="yomi-reader-preferences" aria-labelledby="reader-touch-title"><h2 id="reader-touch-title">{t("prefs_touch")}</h2><div className="yomi-preference-grid">{choice("tapLayout", [["horizontal", p.across], ["vertical", p.down], ["corner", p.corner], ["oneHand", t("turn_hand")]])}{choice("invertTapZones", [["none", t("transition_none")], ["horizontal", t("turn_across")], ["vertical", t("turn_down")], ["both", p.both]])}{choice("hideControlsOnScroll", [["off", p.stay], ["low", p.later], ["medium", p.soon], ["high", p.immediate]])}{choice("zoomAnimationMs", [[0, p.instant], [100, p.quick], [180, p.gentle], [350, p.slow]])}</div>{toggle("swipePages", p.swipeHint)}{toggle("swipeAcrossChapters",p.crossHint)}{toggle("webtoonTapNavigation", p.zonesHint)}{toggle("doubleTapZoom", p.zoomHint)}{toggle("disableZoomOut")}<label className="yomi-preference-slider">{p.padding} <span>{value.sidePadding}%</span><input aria-label={p.padding} type="range" min={0} max={25} value={value.sidePadding} onChange={(event) => patch({ sidePadding: Number(event.target.value) })} /></label>{toggle("verticalNavigator",p.navigatorHint)}{value.verticalNavigator && <>{toggle("navigatorLeft")}<label className="yomi-preference-slider">{p.height} <span>{value.navigatorHeight}%</span><input aria-label={p.height} type="range" min={25} max={90} value={value.navigatorHeight} onChange={(event) => patch({ navigatorHeight: Number(event.target.value) })} /></label></>}</section>
    <section className="yomi-reader-preferences" aria-labelledby="reader-wide-title">
      <h2 id="reader-wide-title">{t("prefs_wide")}</h2>
      <div className="yomi-preference-grid">
        {choice("widePages", [["fit", p.fit], ["split", p.half], ["rotate", p.rotate]])}
        {choice("wideWebtoon", [["fit", p.fit], ["split", p.stack], ["rotate", p.rotate]])}
        {choice("zoomStart", [["automatic", p.follow], ["left", p.left], ["center", p.center], ["right", p.right]])}
      </div>
      {value.widePages === "split" && toggle("reversePagedHalves")}
      {value.wideWebtoon === "split" && toggle("reverseStripHalves")}
      {toggle("autoZoomWide")}
      {toggle("panWidePages")}
      {toggle("pageActions", p.actionsHint)}
      {toggle("autoWebtoon", p.autoHint)}
      {toggle("reverseWideRotation",p.rotateHint)}
      <label className="yomi-preference-choice"><span>{p.stripZoom}</span>
        <ThemedSelect aria-label={p.stripZoom} value={String(value.disableStripZoomOut)}
          onValueChange={next=>patch({disableStripZoomOut:next === "null" ? null : next === "true"})}>
          <option value="null">{p.followPaged}</option><option value="false">{p.allowZoom}</option><option value="true">{p.stopZoom}</option>
        </ThemedSelect>
      </label>
      {toggle("eInkFlash", p.flashHint)}
      {value.eInkFlash && <>
        <div className="yomi-preference-grid">
          {choice("flashEvery", [[1,p.every],[3,interpolate(p.pages,{n:3})],[5,interpolate(p.pages,{n:5})],[10,interpolate(p.pages,{n:10})],[20,interpolate(p.pages,{n:20})]])}
          {choice("flashDuration", [[50,"50 ms"],[90,"90 ms"],[150,"150 ms"],[200,"200 ms"]])}
        </div>
        {toggle("darkFlash")}
      </>}
    </section>
    <section className="yomi-reader-preferences" aria-labelledby="chapter-swipes">
      <h2 id="chapter-swipes">{t("prefs_swipes")}</h2>
      <p>{p.swipeRow}</p>
      <div className="yomi-preference-grid">{choice("swipeLeft",swipe)}{choice("swipeRight",swipe)}</div>
    </section>
    <ReaderExportPreferences />
  </>;
}

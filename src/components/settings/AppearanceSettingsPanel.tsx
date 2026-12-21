import type { PreferenceCopy } from "../../locales/preferences/usePreferenceCopy";
import { NavigationPreferencesPanel } from "./NavigationPreferencesPanel";
import { ThemedSelect } from "../ui/ThemedSelect";
import { Check, Globe, Monitor, Moon, Sun } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "../../hooks/useTranslation";
import { prepareReadingCopy } from "../../locales/translations";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { PALETTES, paletteFor } from "../../theme/palettes";
import { PaletteLandscape } from "../PaletteLandscape";

const languages = [
  ["en", "English"], ["es", "Español"], ["fr", "Français"], ["de", "Deutsch"], ["ja", "日本語"],
  ["pt", "Português"], ["zh", "中文"], ["ru", "Русский"], ["it", "Italiano"], ["ko", "한국어"],
] as const;

export function AppearanceSettingsPanel({copy}: {copy: PreferenceCopy}) {
  const { t, language } = useTranslation();
  const { colorPalette, setColorPalette, showReadingSpirit, setShowReadingSpirit, coverDensity, setCoverDensity, themeMode, setThemeMode, highContrastMode, setHighContrastMode, reducedMotion, setReducedMotion, coverDynamicTheme, setCoverDynamicTheme, setLanguage, experience, updateExperience } = useSettingsStore();
  const selected = paletteFor(colorPalette);
  const description = t(`tone_${selected.id}`);
  const requestedLanguage = useRef(language);
  const changeLanguage = (next: string) => {
    requestedLanguage.current = next;
    const ready = prepareReadingCopy(next);
    if (!ready) setLanguage(next);
    else void ready.then(() => { if (requestedLanguage.current === next) setLanguage(next); });
  };
  return <section className="yomi-appearance" aria-labelledby="appearance-settings-title">
    <div className="prefs-scene" style={{backgroundColor:selected.dark.surface}}>
      <picture><source media="(prefers-color-scheme: light)" srcSet={themeMode === "system" ? "identity/sanctuary-" + selected.id + "-day.webp" : undefined} />
        <img alt="" src={"identity/sanctuary-" + selected.id + (themeMode === "light" ? "-day" : selected.id === "ember" ? "" : "-dark") + ".webp"} />
      </picture>
      <div className="prefs-caption">{t("reading_room")}</div>
      <h2 id="appearance-settings-title" aria-label={copy.themeTitle}>{selected.name}</h2>
      {description !== `tone_${selected.id}` && <p>{description}</p>}
    </div>
    <div className="prefs-colors">
      <strong>{t("appearance_palette")}</strong>
      <div className="yomi-appearance-modes">
        {(["dark", "light", "system"] as const).map((mode) => {
          const Icon = mode === "light" ? Sun : mode === "dark" ? Moon : Monitor;
          return <button key={mode} type="button" aria-pressed={themeMode === mode} onClick={() => setThemeMode(mode)}><Icon aria-hidden="true" /><span>{t(`mode_${mode}`)}</span></button>;
        })}
      </div>
    </div>
    <fieldset aria-label={t("appearance_palette")} id="appearance-palette" tabIndex={-1}>
      <div className="yomi-palette-grid">
        {PALETTES.map((palette) => {
          return <button key={palette.id} type="button" className="yomi-palette-card" aria-label={palette.name} aria-pressed={selected.id === palette.id} onClick={() => setColorPalette(palette.id)}>
            <PaletteLandscape id={palette.id} />
            <div className="yomi-palette-copy"><strong>{palette.name}</strong><div className="yomi-palette-swatches" aria-hidden="true">{palette.swatches.map((color) => <i key={color} style={{ background: color }} />)}</div></div>
            {selected.id === palette.id && <span className="yomi-palette-selection" aria-hidden="true"><Check /></span>}
          </button>;
        })}
      </div>
    </fieldset>
    <div className="yomi-appearance-section yomi-companion-setting">
      <img className="yomi-palette-spirit" src={`identity/spirit-reading-${selected.id}.webp`} alt="" />
      <div><h3>{t("appearance_spirit")}</h3><p className="yomi-setting-description" id="spirit-description">{copy.spiritHint}</p></div>
      <label className="yomi-switch"><input id="appearance-spirit" type="checkbox" checked={showReadingSpirit} onChange={(event) => setShowReadingSpirit(event.target.checked)} aria-label={copy.spiritToggle} aria-describedby="spirit-description" /><span aria-hidden="true" /></label>
    </div>
    <NavigationPreferencesPanel />
    <fieldset id="appearance-density" tabIndex={-1} className="yomi-appearance-section prefs-density">
      <legend>{t("appearance_density")}</legend><div className="prefs-density-sample" aria-hidden="true">
        {Array.from({length:coverDensity === "compact" ? 5 : coverDensity === "normal" ? 4 : 3}, (_,i) => <i key={i}/>)}
      </div><div className="yomi-density-options">{(["compact", "normal", "spacious"] as const).map((density) => <button key={density} type="button" aria-pressed={coverDensity === density} onClick={() => setCoverDensity(density)}>{t(`lib_${density}`)}</button>)}</div>
    </fieldset>
    <fieldset className="yomi-appearance-section"><legend>{t("appearance_background")}</legend><label className="yomi-preference-toggle"><span><strong>{t("appearance_black")}</strong><small id="black-description">{copy.blackHint}</small></span><input type="checkbox" id="appearance-black" aria-label={t("appearance_black")} aria-describedby="black-description" checked={experience.pureBlack} onChange={(event) => updateExperience({ pureBlack: event.target.checked })} /></label><label className="yomi-preference-choice">{copy.dateFormat}<ThemedSelect id="appearance-chapter-dates" aria-label={copy.dateFormat} value={experience.chapterDateFormat} onValueChange={(value) => updateExperience({ chapterDateFormat: value as typeof experience.chapterDateFormat })}><option value="locale">{copy.dateDevice}</option><option value="iso">{copy.dateIso}</option><option value="long">{copy.dateLong}</option></ThemedSelect></label></fieldset>
    <fieldset className="yomi-appearance-section">
      <legend>{t("appearance_comfort")}</legend>
      <div className="yomi-comfort-options">
        {([["appearance-high-contrast", highContrastMode, setHighContrastMode, t("high_contrast")], ["appearance-reduce-motion", reducedMotion, setReducedMotion, t("reduce_motion")], ["appearance-cover-atmosphere", coverDynamicTheme, setCoverDynamicTheme, copy.atmosphere]] as const).map(([id, checked, setter, label]) => <label key={id}><input id={id} type="checkbox" checked={checked} onChange={(event) => setter(event.target.checked)} /><span>{label}</span></label>)}
      </div>
    </fieldset>
    <div className="yomi-appearance-section">
      <label htmlFor="appearance-language">{t("language")}</label><div className="yomi-language-control"><Globe aria-hidden="true" /><ThemedSelect aria-label={t("language")} id="appearance-language" value={language} onValueChange={changeLanguage} className="yomi-field">
        {languages.map(([code, name]) => <option key={code} value={code}><span lang={code}>{name}</span></option>)}
      </ThemedSelect></div>
    </div>
  </section>;
}

import { NavigationPreferencesPanel } from "./NavigationPreferencesPanel";
import { ThemedSelect } from "../ui/ThemedSelect";
import { Check, Globe, Monitor, Moon, Sun } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "../../hooks/useTranslation";
import { prepareReadingCopy } from "../../locales/translations";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { PALETTES, paletteFor } from "../../theme/palettes";
import { PaletteLandscape } from "../PaletteLandscape";

export function AppearanceSettingsPanel() {
  const { t, language } = useTranslation();
  const { colorPalette, setColorPalette, showReadingSpirit, setShowReadingSpirit, coverDensity, setCoverDensity, themeMode, setThemeMode, highContrastMode, setHighContrastMode, reducedMotion, setReducedMotion, coverDynamicTheme, setCoverDynamicTheme, setLanguage } = useSettingsStore();
  const selected = paletteFor(colorPalette);
  const { experience, updateExperience } = useSettingsStore();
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
      <h2 id="appearance-settings-title" aria-label="Appearance and theme">{selected.name}</h2>
      <p>{selected.description}</p>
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
      <div><h3>{t("appearance_spirit")}</h3><p className="yomi-setting-description">Show your companion on the shelf and quiet screens.</p></div>
      <label className="yomi-switch"><input id="appearance-spirit" type="checkbox" checked={showReadingSpirit} onChange={(event) => setShowReadingSpirit(event.target.checked)} aria-label="Show reading spirit" /><span aria-hidden="true" /></label>
    </div>
    <NavigationPreferencesPanel />
    <fieldset id="appearance-density" tabIndex={-1} className="yomi-appearance-section prefs-density">
      <legend>{t("appearance_density")}</legend><div className="prefs-density-sample" aria-hidden="true">
        {Array.from({length:coverDensity === "compact" ? 5 : coverDensity === "normal" ? 4 : 3}, (_,i) => <i key={i}/>)}
      </div><div className="yomi-density-options">{(["compact", "normal", "spacious"] as const).map((density) => <button key={density} type="button" aria-pressed={coverDensity === density} onClick={() => setCoverDensity(density)}>{density[0].toUpperCase() + density.slice(1)}</button>)}</div>
    </fieldset>
    <fieldset className="yomi-appearance-section"><legend>{t("appearance_background")}</legend><label className="yomi-preference-toggle"><span><strong>{t("appearance_black")}</strong><small>Keep the palette’s accents with a quieter black background.</small></span><input type="checkbox" id="appearance-black" aria-label={t("appearance_black")} checked={experience.pureBlack} onChange={(event) => updateExperience({ pureBlack: event.target.checked })} /></label><label className="yomi-preference-choice">Chapter dates<ThemedSelect id="appearance-chapter-dates" aria-label="Chapter date format" value={experience.chapterDateFormat} onValueChange={(value) => updateExperience({ chapterDateFormat: value as typeof experience.chapterDateFormat })}><option value="locale">Follow my device</option><option value="iso">Year-month-day</option><option value="long">Full date</option></ThemedSelect></label></fieldset>
    <fieldset className="yomi-appearance-section">
      <legend>{t("appearance_comfort")}</legend>
      <div className="yomi-comfort-options">
        {([["appearance-high-contrast", highContrastMode, setHighContrastMode, t("high_contrast")], ["appearance-reduce-motion", reducedMotion, setReducedMotion, t("reduce_motion")], ["appearance-cover-atmosphere", coverDynamicTheme, setCoverDynamicTheme, "Atmosphere from book cover"]] as const).map(([id, checked, setter, label]) => <label key={id}><input id={id} type="checkbox" checked={checked} onChange={(event) => setter(event.target.checked)} /><span>{label}</span></label>)}
      </div>
    </fieldset>
    <div className="yomi-appearance-section">
      <label htmlFor="appearance-language">{t("language")}</label><div className="yomi-language-control"><Globe aria-hidden="true" /><ThemedSelect aria-label={t("language")} id="appearance-language" value={language} onValueChange={changeLanguage} className="yomi-field"><option value="en"><span lang="en">English</span></option><option value="es"><span lang="es">Español</span></option><option value="fr"><span lang="fr">Français</span></option><option value="de"><span lang="de">Deutsch</span></option><option value="ja"><span lang="ja">日本語</span></option><option value="pt"><span lang="pt">Português</span></option><option value="zh"><span lang="zh">中文</span></option><option value="ru"><span lang="ru">Русский</span></option><option value="it"><span lang="it">Italiano</span></option><option value="ko"><span lang="ko">한국어</span></option></ThemedSelect></div>
    </div>
  </section>;
}

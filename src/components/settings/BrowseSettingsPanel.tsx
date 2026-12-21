import { Link } from "react-router-dom";
import { useTranslation } from "../../hooks/useTranslation";
import { usePreferenceCopy } from "../../locales/preferences/usePreferenceCopy";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { ThemedSelect } from "../ui/ThemedSelect";

export function BrowseSettingsPanel() {
  const { experience, updateExperience, showNsfw, setShowNsfw } = useSettingsStore();
  const { t } = useTranslation();
  const copy = usePreferenceCopy();
  const toggle = isTauri() ? "flex items-start gap-3" : "yomi-preference-toggle room-toggle";
  const choices = [
    { id: "browse-hide-library", title: copy.hideAdded, hint: copy.hideAddedHint, checked: experience.hideLibraryEntries,
      set: (hideLibraryEntries: boolean) => updateExperience({ hideLibraryEntries }) },
    { id: "browse-mature", title: copy.matureSources, hint: copy.matureHint, checked: showNsfw, set: setShowNsfw },
    { id: "browse-installed-filter", title: copy.filterInstalled, hint: copy.installedHint, checked: experience.applyContentFilterToInstalled,
      set: (applyContentFilterToInstalled: boolean) => updateExperience({ applyContentFilterToInstalled }) },
  ];
  return (
    <section className="yomi-surface p-6" aria-labelledby="browse-preferences-title">
      <h2 id="browse-preferences-title" className="text-xl font-semibold text-slate-100">{t("browsing_preferences")}</h2>
      <div className="mt-6 space-y-5">
        {choices.map(({ id, title, hint, checked, set }) =>
          <label key={id} className={toggle}>
            <input className="mt-1" type="checkbox" id={id} checked={checked} aria-label={title}
              aria-describedby={id + "-hint"} onChange={event => set(event.target.checked)} />
            <span>
              <strong className="block text-sm font-medium text-slate-200">{title}</strong>
              <span id={id + "-hint"} className="mt-1 block text-xs leading-relaxed text-slate-400">{hint}</span>
            </span>
          </label>
        )}
        <label className="block text-sm font-medium text-slate-200">{copy.concurrency}
          <ThemedSelect className="yomi-field mt-2 w-full" id="browse-concurrency"
            aria-label={copy.concurrency} aria-describedby="concurrency-help"
            value={String(experience.searchConcurrency)}
            onValueChange={value => updateExperience({ searchConcurrency: Number(value) as 1 | 3 | 6 })}>
            <option value="1">{copy.single}</option>
            <option value="3">{copy.three}</option>
            <option value="6">{copy.six}</option>
          </ThemedSelect>
          <span id="concurrency-help" className="mt-2 block text-xs text-slate-400">{copy.concurrencyHint}</span>
        </label>
      </div>
      <div className="mt-7 border-t border-white/10 pt-5">
        <h3 className="text-sm font-semibold text-slate-200">{t("extension_stores")}</h3>
        <p className="mt-1 text-xs text-slate-400">{copy.storeHint}</p>
        <Link id="browse-manage-stores" className="yomi-button yomi-button-secondary mt-3" to="/browse/extension-repos">{copy.manageStores}</Link>
      </div>
    </section>
  );
}

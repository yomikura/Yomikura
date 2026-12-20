import {useTranslation} from "../../hooks/useTranslation";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { type ReactNode } from "react";
import { EMPTY_LIBRARY_FILTERS, type LibraryFilterName, type LibraryFilterSet } from "../../stores/experiencePreferences";

export const libraryFilterChoices = (t:ReturnType<typeof useTranslation>["t"]) => [
  ["downloaded", t("downloaded"), t("lib_yes"), t("lib_no")],
  ["unread", t("lib_read"), t("unread"), t("lib_caught")],
  ["started", t("lib_started"), t("lib_yes"), t("lib_no")],
  ["bookmarked", t("chapter_bookmarked"), t("lib_yes"), t("lib_no")],
  ["completed", t("lib_complete"), t("lib_yes"), t("lib_no")],
] as const satisfies readonly [LibraryFilterName, string, string, string][];
const options = ["any", "include", "exclude"] as const;

export function LibraryFilterChoices({ canScope, value, onChange, detailFilters, onClearDetails, perCategorySort, onPerCategorySortChange, children }: {
  canScope: boolean;
  value: LibraryFilterSet;
  onChange: (value: LibraryFilterSet) => void;
  detailFilters: number;
  onClearDetails: () => void;
  perCategorySort: boolean;
  onPerCategorySortChange: (enabled: boolean) => void;
  children: ReactNode;
}) {
  const {t}=useTranslation();
  const { experience, updateExperience } = useSettingsStore();
  return <>
    <header className="yomi-toolbar-panel-heading">
      <strong>{t("filters")}</strong>
      <button type="button" className="yomi-text-link" disabled={!detailFilters && Object.values(value).every((choice) => choice === "any")}
        onClick={() => { onChange({ ...EMPTY_LIBRARY_FILTERS }); onClearDetails(); }}>{t("clear_filters")}</button>
    </header>
    <div className="yomi-library-filter-columns">
      <div className="yomi-library-filter-states">
        {libraryFilterChoices(t).map(([key, label, include, exclude]) => <fieldset key={key}>
          <legend>{label}</legend>
          <div className="yomi-toolbar-segment">
            {options.map((option, index) => <button type="button" aria-pressed={value[key] === option} key={option}
              aria-label={label + ": " + [t("lib_any"), include, exclude][index]}
              onClick={() => onChange({ ...value, [key]: option })}>{[t("lib_any"), include, exclude][index]}</button>)}
          </div>
        </fieldset>)}
      </div>
      <div className="yomi-library-book-filters">
        <strong>{t("nav_details")}</strong>
        {children}
      </div>
    </div>
    <details className="px-4 py-3 text-xs leading-6 text-slate-300">
      <summary className="cursor-pointer">{t("lib_tips")}</summary>
      <p><code dir="ltr">creator:"Mira Lee" -genre:Horror</code></p>
      <p><code dir="ltr">collection:Favorites genre:Fantasy|Drama</code></p>
      <p><code dir="ltr">title: author: artist: source: status: tracking:</code></p>
      <p>{t("lib_syntax")}</p>
    </details>
    <label className="yomi-filter-sort-setting"><input type="checkbox" disabled={!canScope} checked={canScope && experience.perCategoryFilters}
      onChange={e => updateExperience({ perCategoryFilters: e.target.checked })} />{t("lib_per_filter")}</label>
    <label className="yomi-filter-sort-setting"><input type="checkbox" checked={perCategorySort}
      onChange={(event) => onPerCategorySortChange(event.target.checked)} />{t("lib_per_sort")}</label>
  </>;
}

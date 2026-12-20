import {useTranslation} from "../../hooks/useTranslation";
import { useMemo } from "react";
import { ThemedSelect } from "../../components/ui/ThemedSelect";
import { hasMetadataFilters, libraryMetadataChoices, normalizeLibraryText, type LibraryMetadataFilters as Filters, type SearchableBook } from "./libraryMetadataSearch";

export function LibraryMetadataFilters({ value, books, onChange, offline }: {
  value: Filters; books?: SearchableBook[]; onChange: (patch: Partial<Filters>) => void; offline: boolean;
}) {
  const {t}=useTranslation();
  const choices = useMemo(() => libraryMetadataChoices(books ?? []), [books]);
  const genreKey = normalizeLibraryText(value.genre);
  const selectedGenre = choices.genres.find((genre) => normalizeLibraryText(genre) === genreKey);
  return <div className="yomi-metadata-fields">
      <div className="grid gap-2">
        <label className="text-xs text-slate-300">{t("lib_creator")}<input className="yomi-field mt-1 w-full" type="search" dir="auto" placeholder={t("lib_by")}
          value={value.creator} onChange={(event) => onChange({ creator: event.target.value })} disabled={!books} /></label>
        <label className="text-xs text-slate-300">{t("lib_genre")}<ThemedSelect className="yomi-field mt-1 w-full" aria-label={t("lib_genre")}
          value={selectedGenre ?? value.genre} onValueChange={(genre) => onChange({ genre })} disabled={!books}>
          <option value="">{t("lib_genres")}</option>
          {value.genre && !selectedGenre && <option value={value.genre}>{value.genre}</option>}
          {choices.genres.map((genre) => <option value={genre} key={genre}>{genre}</option>)}
        </ThemedSelect></label>
        <label className="text-xs text-slate-300">{t("lib_source")}<ThemedSelect className="yomi-field mt-1 w-full" aria-label={t("lib_source")}
          value={value.source} onValueChange={(source) => onChange({ source })} disabled={!books}>
          <option value="">{t("lib_sources")}</option>
          {value.source && !choices.sources.some(([id]) => id === value.source) && <option value={value.source}>{t("lib_source")} {value.source}</option>}
          {choices.sources.map(([id, name]) => <option value={id} key={id}>{name}</option>)}
        </ThemedSelect></label>
        <label className="text-xs text-slate-300">{t("lib_tracking")}<ThemedSelect className="yomi-field mt-1 w-full" aria-label={t("lib_tracking")}
          value={value.tracking} onValueChange={(tracking) => onChange({ tracking: tracking as Filters["tracking"] })} disabled={!books}>
          <option value="">{t("lib_tracks")}</option><option value="tracked">{t("lib_tracked")}</option><option value="untracked">{t("lib_untracked")}</option>
        </ThemedSelect></label>
      </div>
      {!books ? <p className="text-xs text-slate-400">{t("lib_meta_off")}</p>
        : offline && <p className="text-xs text-slate-400">{t("lib_meta_saved")}</p>}
      {hasMetadataFilters(value) && <button type="button" className="yomi-text-link text-xs"
        onClick={() => onChange({ creator: "", genre: "", source: "", tracking: "" })}>{t("lib_clear")}</button>}
  </div>;
}

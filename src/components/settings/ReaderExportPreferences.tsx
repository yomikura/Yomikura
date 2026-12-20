import {usePreferenceCopy} from "../../locales/preferences/usePreferenceCopy";
import { useTranslation } from "../../hooks/useTranslation";
import { useEffect, useState } from "react";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
export function ReaderExportPreferences() {
  const { t } = useTranslation();
  const p=usePreferenceCopy();
  const { experience, updateExperience } = useSettingsStore(), [folder, setFolder] = useState<string | null>(null), [message, setMessage] = useState<"folderSaved"|"folderError">();
  useEffect(() => { if (isTauri()) void import("@tauri-apps/api/core").then(({ invoke }) => invoke<string | null>("get_reader_export_directory")).then(setFolder).catch(() => setMessage("folderError")); }, []);
  return <section className="yomi-reader-preferences" aria-labelledby="reader-exports-title"><h2 id="reader-exports-title">{t("prefs_export")}</h2><p>{p.exportHint}</p>{isTauri() ? <><p className="break-all text-xs">{folder || p.folderLater}</p><button type="button" className="yomi-button yomi-button-secondary" onClick={async () => { try { const { invoke } = await import("@tauri-apps/api/core"), value = await invoke<string | null>("select_reader_export_directory"); if (value) { setFolder(value); setMessage("folderSaved"); } } catch { setMessage("folderError"); } }}>{p.folder}</button><label className="yomi-preference-toggle"><span><strong>{p.perBook}</strong><small>{p.numbered}</small></span><input type="checkbox" aria-label={p.perBook} checked={experience.reader.exportTitleFolders} onChange={(event) => updateExperience((current) => ({ reader: { ...current.reader, exportTitleFolders: event.target.checked } }))} /></label></> : <p>{p.browser}</p>}{message && <p role="status">{p[message]}</p>}</section>;
}

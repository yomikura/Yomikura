import "./restoreSections.css";
import { useLayoutEffect, useId, useRef, useState } from "react";
import type { RestoreFlags, RestoreSelection } from "../../api/suwayomi/backupUpload";
import { useTranslation } from "../../hooks/useTranslation";
import type { TranslationKey } from "../../locales/translations";

const sections: [keyof RestoreFlags,TranslationKey,TranslationKey,boolean?][] = [
  ["includeManga","restore_books","restore_books_detail"],
  ["includeCategories","restore_categories","restore_collections_detail"],
  ["includeChapters","restore_chapters","book_chapters_detail",true],
  ["includeHistory","restore_history_label","restore_history_detail",true],
  ["includeTracking","restore_tracker_links","restore_trackers_detail",true],
  ["includeClientData","restore_client_data","restore_client_detail"],
  ["includeServerSettings","restore_server_settings","restore_server_detail"],
];

export default function RestoreBackupDialog({ fileName, server, onSelect }: { fileName: string; server: string; onSelect: (selection: RestoreSelection | null) => void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const description = useId();
  const upload = useId();
  const destination=new URL(server);
  const [choices, setChoices] = useState<RestoreFlags>({
    includeManga: true, includeCategories: true, includeChapters: true, includeHistory: true,
    includeTracking: true, includeClientData: true, includeServerSettings: false,
  });
  const flags = {
    ...choices,
    includeChapters: choices.includeManga && choices.includeChapters,
    includeHistory: choices.includeManga && choices.includeHistory,
    includeTracking: choices.includeManga && choices.includeTracking,
  };
  const selected = sections.filter(([key])=>flags[key]).map(([,label])=>t(label));

  // Let the browser restore focus before React removes the dialog node.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return <dialog ref={dialog} aria-modal="true" onKeyDown={event=>event.stopPropagation()}
    aria-labelledby={title} aria-describedby={description+" "+upload}
    className="yomi-dialog restore-sections"
    onCancel={(event) => { event.preventDefault(); onSelect(null); }}>
    <form onSubmit={(event) => {
      event.preventDefault();
      if (selected.length) onSelect({ flags, sections: selected });
    }}>
      <div className="yomi-dialog-copy">
        <h2 id={title}>{t("choose_restore_sections")}</h2>
        <p id={description} className="break-all">{t("restore_select_from", { file: fileName })}</p>
      </div>
      <div className="restore-options">
      <details>
        <summary>{t("restore_phone")}</summary>
        <p>{t("restore_phone_data")}</p>
        <p>{t("restore_phone_help")}</p>
      </details>
      <fieldset aria-label={t("backup_sections")}>
        {sections.map(([key,label,detail,requiresBooks]) => <label key={key} className="yomi-preference-toggle">
          <span><strong>{t(label)}</strong><small>{t(detail)}{requiresBooks && ` ${t("restore_requires_books")}`}</small></span>
          <input type="checkbox" aria-label={t(label)} checked={flags[key]}
            disabled={requiresBooks && !flags.includeManga}
            onChange={(event) => setChoices({ ...choices, [key]: event.target.checked })} />
        </label>)}
      </fieldset>
      </div>
      <p id={upload}>
        {t("restore_upload_notice",{server:destination.origin+destination.pathname.replace(/\/$/,"")})}
      </p>
      <div className="yomi-dialog-actions">
        <button type="button" autoFocus className="yomi-button yomi-button-secondary" onClick={() => onSelect(null)}>{t("cancel")}</button>
        <button type="submit" aria-describedby={upload} className="yomi-button yomi-button-primary" disabled={!selected.length}>{t("review_restore")}</button>
      </div>
    </form>
  </dialog>;
}

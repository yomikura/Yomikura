import { readerActionLabels, readerKeyName } from "./readerKeyLabels";
import "./readerShortcutHelp.css";
import { useModalFocus } from "../../hooks/useModalFocus";
import { useTranslation } from "../../hooks/useTranslation";
import { isTauri, useSettingsStore, type ReaderMode } from "../../stores/useSettingsStore";
import { effectiveReaderKeys, type ReaderKeyAction } from "./readerKeyboard";

export function ReaderShortcutHelp({ mode, onClose }: { mode?: ReaderMode; onClose: () => void }) {
  const { t } = useTranslation();
  const bindings = useSettingsStore((state) => state.customKeybinds);
  const pageActions = useSettingsStore((state) => state.experience.reader.pageActions);
  const focused = useSettingsStore((state) => state.experience.reader.keyboardScope === "focused");
  const focus = useModalFocus(true, onClose);
  const active = [...effectiveReaderKeys(bindings, mode)];
  // Group related commands without changing the precedence of custom keys.
  const navigation: ReaderKeyAction[] = ["nextPage","prevPage","firstPage","lastPage","previousChapter","nextChapter"];
  if (mode !== "WEBTOON") navigation.push("cycleFit","cycleSpread");
  const actions: ReaderKeyAction[] = [...navigation,"toggleControls","toggleOverlay","autoplay","slower","faster"];
  const rows: [string, string[]][] = actions.map(action => {
    const keyAction = mode === "RTL" && action === "nextPage" ? "prevPage" : mode === "RTL" && action === "prevPage" ? "nextPage" : action;
    return [t(readerActionLabels[keyAction]), active.filter(([, usedBy]) => usedBy === action).map(([key]) => readerKeyName(key, t))];
  });
  rows.push([t("keys_zoom"), ["+ / =", "−", "0"]]);
  if (pageActions) rows.push([t("reader_page_actions"), [t("keys_menu"), "Shift + F10"]]);
  if (mode && isTauri()) rows.push([t("keys_full"),["F11"]]);
  rows.push([t("keys_help"), ["?"]]);
  return <div className="fixed inset-0 z-[90] grid place-items-center bg-black/70 p-4" onMouseDown={(event) => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <div {...focus} role="dialog" aria-modal="true" aria-labelledby="reader-keyboard-dialog-title" className="yomi-surface shortcut-sheet">
      <div className="flex items-center justify-between gap-4">
        <h2 id="reader-keyboard-dialog-title" className="text-lg font-semibold">{t("reader_shortcuts")}</h2>
        <button type="button" className="yomi-button yomi-button-secondary" onClick={onClose}>{t("close")}</button>
      </div>
      {!mode && <p className="mt-3 text-sm text-slate-300">{t("keys_outside")}</p>}
      <p className="my-3 text-sm">{t(focused ? "keys_focus" : "keys_global")}</p>
      <dl>
        {rows.map(([label, keys],index) => (
          <div key={label} className={index===navigation.length?"shortcut-break":undefined}>
            <dt>{label}</dt>
            <dd>{keys.length ? keys.map((key) => <kbd key={key}>{key}</kbd>) : t("keys_none")}</dd>
          </div>
        ))}
      </dl>
    </div>
  </div>;
}

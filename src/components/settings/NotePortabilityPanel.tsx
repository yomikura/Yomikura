import { useBackupCopy } from "../../locales/backup/useBackupCopy";
import { useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { captureNoteExport, downloadNoteExport, importNoteExport, parseNoteExport } from "../../features/manga/notePortability";
import { useFeedback } from "../ui/FeedbackProvider";
export function NotePortabilityPanel() {
  const { copy, message: format } = useBackupCopy();
  const { serverBaseUrl, mockMode } = useSettingsStore(), { confirm } = useFeedback();
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const backend = progressBackend(serverBaseUrl, mockMode);
  const input = useRef<HTMLInputElement>(null);
  const returnFocus = useRef(false);
  useLayoutEffect(() => {
    if (busy || !returnFocus.current) return;
    returnFocus.current = false;
    if (document.activeElement === document.body) input.current?.focus();
  }, [busy]);

  async function exportNotes() {
    setBusy(true);
    setMessage("");
    try {
      downloadNoteExport(await captureNoteExport(backend));
      setMessage(copy.notesSent);
    } catch {
      setMessage(copy.notesError);
    } finally {
      setBusy(false);
    }
  }

  async function importNotes(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    returnFocus.current = document.activeElement === input.current;
    setBusy(true);
    setMessage("");
    try {
      if (file.size > 10 * 1024 * 1024) {
        setMessage(copy.notesSize);
        return;
      }
      const text = await file.text();
      let count: number;
      try {
        count = parseNoteExport(text).notes.length;
      } catch {
        // A parser message can quote private content from a malformed export.
        setMessage(copy.notesInvalid);
        return;
      }
      if (!await confirm({
        title: copy.notesQuestion,
        detail: format("notesReview", { count }),
        confirmLabel: copy.notesConfirm,
      })) return;
      const result = await importNoteExport(text, backend);
      setMessage(format("notesResult", result));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : copy.notesFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="border-t border-white/10 pt-5" aria-labelledby="note-portability-title">
      <h3 id="note-portability-title" className="text-base font-semibold text-slate-200">{copy.notesTitle}</h3>
      <p className="mt-2 text-sm text-slate-400">{copy.notesHint}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" disabled={busy} className="yomi-button yomi-button-secondary" onClick={exportNotes}>
          {copy.notesExport}
        </button>
        <label className={`yomi-button yomi-button-secondary focus-within:outline focus-within:outline-2 focus-within:outline-offset-4 ${busy ? "opacity-50" : "cursor-pointer"}`}>
          {copy.notesImport}
          <input ref={input} type="file" aria-label={copy.notesImport} accept=".json"
            className="sr-only" disabled={busy} onChange={importNotes} />
        </label>
      </div>
      {message && <p className="mt-3 text-sm text-slate-400" role="status">{message}</p>}
    </section>
  );
}

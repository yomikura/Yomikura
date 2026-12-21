import { useBackupCopy } from "../../locales/backup/useBackupCopy";
import { useTranslation } from "../../hooks/useTranslation";
import { backupOwner, checkBackupOwner } from "../../api/suwayomi/backupOwner";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BACKUPS_CHANGED_EVENT, LibraryBackupError, backupErrorMessage, listLibraryBackups, openLibraryBackupFolder, readLibraryBackup, removeLibraryBackup, type LibraryBackup } from "../../api/suwayomi/backupStorage";
import { exportLibraryBackup } from "../../api/suwayomi/libraryBackups";
import { normalizeCacheServerUrl } from "../../api/suwayomi/offlineCache";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { useFeedback } from "../ui/FeedbackProvider";
import { downloadNoteExport, importNoteExport } from "../../features/manga/notePortability";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { readLibraryIdentity } from "../../api/suwayomi/libraryIdentity";

export function SavedBackupsPanel({ busy, onRestore }: { busy: boolean; onRestore: (file: File) => Promise<void> }) {
  const { t, language } = useTranslation();
  const { copy, describe, message: format } = useBackupCopy();
  const { serverBaseUrl, mockMode, connectionStatus } = useSettingsStore();
  const server = normalizeCacheServerUrl(serverBaseUrl);
  const client = useQueryClient();
  const { confirm, notify } = useFeedback();
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const queryKey = ["library-backups", server, "inventory"];
  const backups = useQuery({ queryKey, queryFn: async () => {
    let skipped = 0;
    const records = await listLibraryBackups(server,()=>{skipped++;});
    return { records, skipped };
  }, enabled: !!server && !mockMode });
  const identity = useQuery({ queryKey: ["backup-library-identity", server], queryFn: async () => await readLibraryIdentity(server) ?? null, enabled: !!server && !mockMode && connectionStatus === "connected", retry: false, refetchInterval: 30000 });

  useEffect(() => {
    setMessage("");
    const refresh = () => { void client.invalidateQueries({ queryKey: ["library-backups", server] }); void client.invalidateQueries({ queryKey: ["backup-library-identity", server] }); };
    window.addEventListener(BACKUPS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(BACKUPS_CHANGED_EVENT, refresh);
  }, [client, server]);

  const run = async (action: () => Promise<void>) => {
    setWorking(true);
    setMessage("");
    try { await action(); }
    catch (error) { setMessage(backupErrorMessage(error)); }
    finally { setWorking(false); }
  };

  const restore = async (backup: LibraryBackup) => {
    const owner=backupOwner();
    const { bytes } = await readLibraryBackup(server, backup.id);
    checkBackupOwner(owner);
    await onRestore(new File([new Uint8Array(bytes)], backup.fileName, { type: "application/gzip" }));
  };

  return <section aria-label={copy.saved} className="space-y-3 border-t border-white/10 pt-5">
    <h3 className="font-semibold text-slate-200">{copy.saved}</h3>
    <p className="text-xs leading-5 text-slate-400">
      {isTauri() ? copy.folderHint : copy.browserHint}
      {" "}{copy.originHint}
    </p>
    {isTauri() && <button type="button" className="yomi-button yomi-button-secondary" disabled={busy || working} onClick={() => void run(openLibraryBackupFolder)}>{copy.folder}</button>}
    {(message || backups.error) && <p role="alert" className="text-sm text-red-400">{message || backupErrorMessage(backups.error)}</p>}
    {!!backups.data?.skipped && <p role="alert">{copy.skipped}</p>}
    {identity.isError && <p role="status" className="text-sm text-slate-400">{copy.originError}</p>}
    {backups.isPending && !mockMode ? <p className="text-sm text-slate-400">{copy.loadingSaved}</p> : !backups.data?.records.length && <p className="text-sm text-slate-400">{copy.noSaved}</p>}
    <ul className="space-y-3">
      {backups.data?.records.map((backup) => <li key={backup.id} className="rounded-lg border border-white/10 p-3">
        <p className="break-all text-sm font-medium text-slate-200" dir="auto">{backup.fileName}</p>
        {backup.sections && <p className="text-xs text-slate-400">{copy.requested} · {describe(backup.sections)}</p>}
        <p className="mt-1 text-xs text-slate-400">{!backup.libraryId ? copy.earlier : connectionStatus !== "connected" || !identity.data ? copy.unchecked : identity.data.marker === backup.libraryId ? copy.match : copy.other}</p>
        <p className="mt-1 text-xs text-slate-400">{backup.purpose === "safety" ? copy.safety : backup.purpose === "scheduled" ? copy.auto : copy.manual} · {new Date(backup.createdAt).toLocaleString(language)} · {Math.ceil(backup.size / 1024).toLocaleString(language)} KiB</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="yomi-button yomi-button-secondary" disabled={busy || working} onClick={() => void run(() => exportLibraryBackup(server, backup.id))}>{copy.export}</button>
          <button type="button" className="yomi-button yomi-button-secondary" disabled={busy || working || mockMode} onClick={() => void run(() => restore(backup))}>{copy.restore}</button>
          {backup.notesSnapshot && <><button type="button" className="yomi-button yomi-button-secondary" disabled={busy || working} onClick={() => void run(async () => downloadNoteExport((await readLibraryBackup(server, backup.id)).backup.notesSnapshot!, backup.fileName.replace(/\.tachibk$/, "-notes.json")))}>{copy.exportNotes}</button><button type="button" className="yomi-button yomi-button-secondary" disabled={busy || working || mockMode} onClick={() => void run(async () => {
            const owner=backupOwner(), backend=progressBackend(server);
            if (!backup.libraryId || backup.libraryId!==backend.libraryId) throw new LibraryBackupError("Use the original library to import these notes, or export them for review.");
            if (await confirm({ title: copy.addTitle, detail: copy.addHint, confirmLabel: copy.addNotes, cancelLabel: t("cancel") })) {
              checkBackupOwner(owner);
              const retained = (await readLibraryBackup(server, backup.id)).backup;
              if (retained.libraryId!==backend.libraryId) throw Error("The saved library changed. Review this copy again.");
              await assertLibrarySession(server,backend.libraryId);
              checkBackupOwner(owner);
              const result = await importNoteExport(retained.notesSnapshot!, backend, ()=>checkBackupOwner(owner));
              notify(`${result.added} notes added; ${result.kept} existing notes kept; ${result.unmatched} unmatched books skipped.`, "success");
            }
          })}>{copy.addNotes}</button></>}
          <button type="button" className="yomi-button yomi-button-secondary" disabled={busy || working} onClick={() => void run(async () => {
            if (await confirm({ title: copy.removeTitle, detail: format("removeFile", { file: "\u2068" + backup.fileName + "\u2069" }), confirmLabel: copy.removeConfirm, cancelLabel: t("cancel"), danger: true })) {
              await removeLibraryBackup(server, backup.id);
            }
          })}>{copy.remove}</button>
        </div>
      </li>)}
    </ul>
  </section>;
}

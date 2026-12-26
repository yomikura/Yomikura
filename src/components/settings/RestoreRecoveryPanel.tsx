import { useTranslation } from "../../hooks/useTranslation";
import { extraReadingCopy } from "../../locales/translations";
import { restoreEnglish } from "../../locales/restoreEnglish";
import { SettingsActivity } from "./SettingsActivity";
import { backupOwner, checkBackupOwner } from "../../api/suwayomi/backupOwner";
import { useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { readLibraryIdentity } from "../../api/suwayomi/libraryIdentity";
import { RestoreReviewNeeded, RestoreBusy, withRestoreLock, RESTORE_STORAGE_KEY } from "../../api/suwayomi/restoreIdentity";
import { useEffect, useRef, useState } from "react";
import { useIsMutating } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { createGraphqlClient } from "../../api/graphql/client";
import { pendingLibraryRestore, finishLibraryRestore, LIBRARY_RESTORE_EVENT } from "../../api/suwayomi/restoreIdentity";
import { validateServerBaseUrl } from "../../config/server";
import { useFeedback } from "../ui/FeedbackProvider";
import { RESTORE_BACKUP_MUTATION_KEY } from "./backupRestore";

type RecoveryState = "changed" | "checking" | "busy" | "running" | "unconfirmed" | "expired" | "failed" | "unreachable";

async function fetchRestoreStatus(server: string, id: string, signal = AbortSignal.timeout(10000)) {
  const client = createGraphqlClient(`${server.replace(/\/+$/, "")}/api/graphql`, undefined, "live");
  const result = await client.GetRestoreStatus({ id }, undefined, signal);
  if (result.restoreStatus === undefined) throw new Error("Suwayomi did not return a restore status.");
  return result.restoreStatus;
}

function isCurrentRestore(server: string, token: string) {
  const current = useSettingsStore.getState();
  return !current.mockMode && current.serverBaseUrl === server && pendingLibraryRestore(server)?.token === token;
}

async function resumeLibrary(server: string, token: string, owner:string, reviewedMarker?:string|null) {
  checkBackupOwner(owner);
  if (!isCurrentRestore(server, token)) return false;
  await withRestoreLock(()=>finishLibraryRestore(server, token,()=>checkBackupOwner(owner),reviewedMarker));
  checkBackupOwner(owner);
  const current = useSettingsStore.getState();
  if (current.serverBaseUrl === server && !current.mockMode) {
    useSettingsStore.setState({ connectionStatus: "connected", errorMessage: "" });
    return true;
  }
  return false;
}

export function RestoreRecoveryPanel() {
  const { serverBaseUrl, mockMode, activeProfileId, profiles } = useSettingsStore();
  useDesktopAuthRevision();
  const {language} = useTranslation();
  const copy = extraReadingCopy(language);
  const label = (key: keyof typeof restoreEnglish) => copy?.[key] ?? restoreEnglish[key];
  // Language loading must not cancel or restart a restore status request.
  const completion = useRef("");
  completion.current = label("rr_completed");
  const owner=backupOwner();
  const { confirm, notify } = useFeedback();
  const uploading = useIsMutating({ mutationKey: RESTORE_BACKUP_MUTATION_KEY }) > 0;
  const [revision, setRevision] = useState(0);
  const [recovery, setRecovery] = useState<{ token: string; state: RecoveryState }>();
  const [recovering, setRecovering] = useState(false);
  const pending = !mockMode && validateServerBaseUrl(serverBaseUrl).valid ? pendingLibraryRestore(serverBaseUrl) : undefined;
  const wrongProfile=!!pending?.profile && pending.profile!==activeProfileId;
  const detached = wrongProfile && !profiles.some(p => {
    const url = validateServerBaseUrl(p.url);
    const selected = validateServerBaseUrl(serverBaseUrl);
    return p.id===pending?.profile && url.valid && selected.valid && url.normalizedUrl===selected.normalizedUrl;
  });
  const token = pending?.token;
  const jobId = pending?.id;

  useEffect(() => {
    const changed = () => setRevision((value) => value + 1);
    window.addEventListener(LIBRARY_RESTORE_EVENT, changed);
    const storage = (event: StorageEvent) => {
      if (event.key===RESTORE_STORAGE_KEY) {
        window.dispatchEvent(new Event(LIBRARY_RESTORE_EVENT));
      }
    };
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener("storage", storage);
      window.removeEventListener(LIBRARY_RESTORE_EVENT, changed);
    };
  }, []);

  useEffect(() => {
    if (!token || wrongProfile && !detached || uploading || recovering) return;
    const active = new AbortController();
    let checking = false;
    const update = (state: RecoveryState) => {
      if (!active.signal.aborted) setRecovery(prior => {
        // Losing the upload reply is less specific than an identity change
        // observed during review. Polling must not erase that warning.
        if (prior?.token === token && prior.state === "changed" &&
            (state === "unconfirmed" || state === "expired" || state === "failed")) return prior;
        return {token,state};
      });
    };
    const check = async () => {
      if (checking) return;
      checking = true;
      try {
        if (!jobId) {
          await withRestoreLock(async()=>update("unconfirmed"));
          return;
        }
        const status = await fetchRestoreStatus(serverBaseUrl, jobId, AbortSignal.any([active.signal, AbortSignal.timeout(10000)]));
        if (active.signal.aborted) return;
        if (status?.state === "SUCCESS") {
          if (detached) {update("changed"); return;}
          if (await resumeLibrary(serverBaseUrl, token,owner)) notify(completion.current, "success");
        } else {
          update(status === null ? "expired" : status.state === "FAILURE" ? "failed" : "running");
        }
      } catch (error) {
        update(error instanceof RestoreBusy ? "busy" : error instanceof RestoreReviewNeeded ? "changed" : "unreachable");
      } finally {
        checking = false;
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), 5000);
    return () => {
      active.abort();
      window.clearInterval(timer);
    };
  }, [token, jobId, uploading, recovering, revision, serverBaseUrl, notify, owner, wrongProfile, detached]);

  if (!token) return null;
  if (wrongProfile && !detached) return <SettingsActivity><p role="status">{label("rr_wrong")}</p></SettingsActivity>;
  const state = !uploading && recovery?.token === token ? recovery.state : detached ? "changed" : "checking";
  const reviewAvailable = state === "changed" || state === "unconfirmed" || state === "expired" || state === "failed";

  const keepCurrentLibrary = async () => {
    if (!reviewAvailable || recovering || !isCurrentRestore(serverBaseUrl, token)) return;
    setRecovering(true);
    try {
      const marker=(await readLibraryIdentity(serverBaseUrl))?.marker;
      checkBackupOwner(owner);

      const accepted = await confirm({
        title: label("rr_question"),
        detail: [detached && label("rr_detached"), !marker && label("rr_marker"),
          "\u2066" + serverBaseUrl + "\u2069", label("rr_detail")].filter(Boolean).join("\n"),
        confirmLabel: label("rr_confirm"),
        cancelLabel: copy?.cancel ?? "Cancel",
      });
      if (!accepted || !isCurrentRestore(serverBaseUrl, token)) return;
      checkBackupOwner(owner);
      if (detached && useSettingsStore.getState().profiles !== profiles) return;
      const latestId = pendingLibraryRestore(serverBaseUrl)?.id;
      if (latestId !== jobId) return;
      const status = latestId ? await fetchRestoreStatus(serverBaseUrl, latestId) : null;
      if (status && status.state !== "FAILURE" && status.state !== "SUCCESS") {
        setRecovery({ token, state: "running" });
        return;
      }
      if (await resumeLibrary(serverBaseUrl, token,owner,marker??null)) notify(label("rr_kept"), "success");
    } catch (error) {
      setRecovery({ token, state: error instanceof RestoreBusy ? "busy" : error instanceof RestoreReviewNeeded ? "changed" : "unreachable" });
    } finally {
      setRecovering(false);
    }
  };

  return <SettingsActivity><section className="yomi-content-surface mb-5 p-5" aria-label={label("rr_region")}>
    <h3 className="font-semibold">{label("rr_heading")}</h3>
    <p role="status" className="my-3 text-sm text-slate-400">{label(`rr_${state}`)}</p>
    <div className="flex flex-wrap items-center gap-3">
      <button className="yomi-button yomi-button-secondary" disabled={uploading || recovering} onClick={() => setRevision((value) => value + 1)}>{label("rr_check")}</button>
      {reviewAvailable && <button className="yomi-button yomi-button-secondary" aria-disabled={recovering} onClick={() => void keepCurrentLibrary()}>{label("rr_keep")}</button>}
      <Link className="yomi-text-link" to="/settings/backup">{label("rr_open")}</Link>
    </div>
  </section></SettingsActivity>;
}

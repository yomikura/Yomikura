import { useTrackerCopy } from "../../locales/tracker/useTrackerCopy";
import { TrackingBusyError } from "../../api/suwayomi/trackingCoordination";
import { Waiting } from "../../components/ui/Waiting";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2Off, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { createGraphqlClient } from "../../api/graphql/client";
import { editTrackerRecord, synchronizeLinkedTrackersNow, trackerExternalUrl, TrackingActionError, unlinkTrackerRecord, type BoundTrackerRecord } from "../../api/suwayomi/trackingActions";
import { useSettingsStore } from "../../stores/useSettingsStore";
import {useDesktopAuthRevision} from "../../api/suwayomi/desktopAuth";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { useFeedback } from "../../components/ui/FeedbackProvider";
import { TrackerWorkSearch } from "./TrackerWorkSearch";
import { TrackerEditForm } from "./TrackerEditForm";

export function TrackerPanel({ mangaId, mangaTitle }: { mangaId: number; mangaTitle: string }) {
  const backend = useProgressBackend();
  const profile=useSettingsStore(s=>s.activeProfileId), auth=useDesktopAuthRevision();
  return backend ? <BookTrackers key={JSON.stringify([backend.key,backend.libraryId,profile,auth,mangaId])}
    backend={backend} mangaId={mangaId} mangaTitle={mangaTitle} /> : null;
}

function BookTrackers({ backend, mangaId, mangaTitle }: { backend: ProgressBackend; mangaId: number; mangaTitle: string }) {
  const { labels, language, t } = useTrackerCopy();
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 20 });
  const returnToEdit = useRef<number>();
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const client = useQueryClient();
  const { notify } = useFeedback();
  const [editing, setEditing] = useState<BoundTrackerRecord>();
  const returnToLink = useRef<number>();
  const [searchingTracker, setSearchingTracker] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const generation = useRef(0);
  useEffect(() => {
    generation.current += 1; setEditing(undefined); setSearchingTracker(undefined); setBusy(false); setErrorMsg("");
    return () => { generation.current += 1; };
  }, [backend.key, mangaId]);
  const key = ["manga-trackers", mangaId, backend.key, backend.libraryId,useSettingsStore(s=>s.activeProfileId),useDesktopAuthRevision()];
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: key, queryFn: ({ signal }) => sdk.GetMangaTrackers({ mangaId }, undefined, signal), refetchOnWindowFocus: false });
  const refresh = () => client.invalidateQueries({ queryKey: key });
  const run = async (action: () => Promise<unknown>, success?: () => void) => {
    const request = generation.current; setBusy(true); setErrorMsg("");
    try { await action(); if (request === generation.current) success?.(); }
    catch (failure) { if (request === generation.current) setErrorMsg(failure instanceof TrackingActionError || failure instanceof TrackingBusyError ? failure.message : labels.failed); }
    finally { await refresh(); if (request === generation.current) setBusy(false); }
  };
  if (isLoading) return <Waiting message="wait_tracker" shape="chapters"/>;
  if (isError) return <div className="rounded-xl border border-white/10 bg-ink-900 p-4 text-center"><p role="alert" className="text-sm text-red-300">{labels.load}</p><button type="button" onClick={() => void refetch()} className="yomi-button yomi-button-secondary mt-3"><RefreshCw />{labels.retry}</button></div>;
  const trackers = data?.trackers.nodes ?? [];
  const records = data?.manga.trackRecords.nodes ?? [];
  return <div className="yomi-book-tracker-list">
    {!!records.length && <button type="button" disabled={busy} onClick={() => {
        let confirmed = 0;
        void run(async () => { confirmed = (await synchronizeLinkedTrackersNow(backend, mangaId)).confirmed; }, () => { if (confirmed) notify(labels.confirmed, "success"); });
      }} className="yomi-button yomi-button-secondary"><RefreshCw className={busy ? "animate-spin" : ""} />{labels.sync}</button>}
    {errorMsg && <p role="alert" className="text-xs text-red-300">{errorMsg}</p>}
    <div className="yomi-book-tracker-cards">{trackers.map((tracker) => {
      const record = records.find((item) => item.trackerId === tracker.id);
      const searching = searchingTracker === tracker.id;
      const loggedIn = tracker.isLoggedIn && !tracker.isTokenExpired;
      const remoteUrl = trackerExternalUrl(record?.remoteUrl, backend.serverBaseUrl);
      return <section key={tracker.id} aria-label={tracker.name} className="yomi-book-tracker-card" data-linked={!!record || undefined}>
        <div className="yomi-book-tracker-heading"><h4>{tracker.name}</h4>
          {!loggedIn ? <Link to="/settings/advanced#tracker-accounts" className="text-xs text-yomi-jade underline">{tracker.isTokenExpired ? labels.signIn : t("detail_tracker")}</Link>
            : record ? <span className="rounded bg-yomi-jade/10 px-2 py-0.5 text-xs font-semibold text-yomi-jade">{labels.linked}</span> : (
              <button type="button" aria-label={`${labels.link} ${tracker.name}`} disabled={busy}
                ref={button => {
                  if (!button || searching || returnToLink.current !== tracker.id) return;
                  returnToLink.current = undefined;
                  button.focus();
                }} hidden={searching} onClick={() => {
                  setSearchingTracker(tracker.id);
                  setEditing(undefined);
                  setErrorMsg("");
                }} className="yomi-button yomi-button-secondary">
                {labels.link}
              </button>
            )}
        </div>
        {record && <div className="mt-4 space-y-3 border-t border-white/5 pt-3">
          {editing?.id === record.id ? <TrackerEditForm key={editing.id} record={editing} tracker={tracker} busy={busy} onCancel={() => { returnToEdit.current = record.id; setEditing(undefined); }} onSave={(patch) => void run(() => editTrackerRecord(backend, mangaId, editing, patch), () => setEditing(undefined))} /> : <>
            <div className="space-y-1 text-xs text-slate-400"><p>{labels.title} · {remoteUrl ? <a href={remoteUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-slate-200 underline">{record.title}</a> : <strong className="text-slate-200">{record.title}</strong>}</p><p>{labels.status} · <strong className="text-slate-200">{tracker.statuses.find((item) => item.value === record.status)?.name ?? labels.unknown}</strong></p><p>{labels.score} · <strong className="text-slate-200">{record.displayScore || record.score || labels.none}</strong></p><p>{labels.progress} · <strong className="text-slate-200"><bdi>{number.format(record.lastChapterRead)} / {record.totalChapters ? number.format(record.totalChapters) : "?"}</bdi></strong></p>{record.private && <p>{labels.private}</p>}</div>
            <div className="flex gap-2"><button type="button" ref={button => {
              if (!button || returnToEdit.current !== record.id) return;
              returnToEdit.current = undefined;
              button.focus();
            }} disabled={busy || !loggedIn} onClick={() => { setEditing(record); setSearchingTracker(undefined); setErrorMsg(""); }} className="yomi-button yomi-button-secondary">{labels.edit}</button><button type="button" aria-label={`${labels.unlink} ${tracker.name}`} disabled={busy} onClick={() => void run(() => unlinkTrackerRecord(backend, mangaId, record), () => { setEditing(undefined);  })} className="yomi-icon-button danger"><Link2Off className="h-4 w-4" /></button></div>
          </>}
        </div>}
        {!record && loggedIn && searching && <TrackerWorkSearch key={`${backend.key}:${mangaId}:${tracker.id}`} backend={backend} mangaId={mangaId} mangaTitle={mangaTitle} trackerId={tracker.id} supportsPrivate={tracker.supportsPrivateTracking} onClose={() => {
          returnToLink.current = tracker.id;
          setSearchingTracker(undefined);
        }} onLinked={() => { setSearchingTracker(undefined); setErrorMsg(""); void refresh();  }} />}
      </section>;
    })}</div>
    {!trackers.length && <p className="py-4 text-center text-sm text-slate-400">{labels.empty}</p>}
  </div>;
}

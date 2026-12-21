import { useTrackerCopy } from "../../locales/tracker/useTrackerCopy";
import { TrackingBusyError } from "../../api/suwayomi/trackingCoordination";
import { Waiting } from "../../components/ui/Waiting";
import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { LibraryCover } from "../../components/library/LibraryCover";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { bindTrackerWork, searchTrackerWorks, trackerExternalUrl, TrackingActionError, type TrackerSearchResult } from "../../api/suwayomi/trackingActions";

export function TrackerWorkSearch({ backend, mangaId, mangaTitle, trackerId, supportsPrivate, onLinked, onClose }: {
  backend: ProgressBackend; mangaId: number; mangaTitle: string; trackerId: number; supportsPrivate: boolean;
  onLinked: () => void; onClose: () => void;
}) {
  const { labels, language } = useTrackerCopy();
  const [query, setQuery] = useState(mangaTitle);
  const [results, setResults] = useState<TrackerSearchResult[]>([]);
  const [selected, setSelected] = useState<TrackerSearchResult>();
  const [privateTrack, setPrivateTrack] = useState(false);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState<"search" | "bind" | null>(null);
  const [error, setError] = useState("");
  const generation = useRef(0);
  useEffect(() => () => { generation.current += 1; }, []);
  const cancel = () => {
    generation.current += 1;
    onClose();
  };
  const search = async () => {
    if (busy || !query.trim()) return;
    const request = ++generation.current;
    // A failed repeat search must not make an older result actionable.
    setBusy("search");
    setError("");
    setSelected(undefined);
    setResults([]);
    setSearched(false);
    try {
      const found = await searchTrackerWorks(backend, mangaId, trackerId, query);
      if (request === generation.current) { setResults(found); setSearched(true); }
    } catch (failure) { if (request === generation.current) setError(failure instanceof TrackingActionError ? failure.message : labels.searchFailed); }
    finally { if (request === generation.current) setBusy(null); }
  };
  const bind = async () => {
    if (!selected || busy) return;
    const request = ++generation.current; setBusy("bind"); setError("");
    try {
      await bindTrackerWork(backend, mangaId, trackerId, selected, privateTrack);
      if (request === generation.current) onLinked();
    } catch (failure) { if (request === generation.current) setError(failure instanceof TrackingActionError || failure instanceof TrackingBusyError ? failure.message : labels.failed); }
    finally { if (request === generation.current) setBusy(null); }
  };
  return <div className="mt-4 space-y-3 border-t border-white/10 pt-4" aria-busy={!!busy} onKeyDown={event => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    event.stopPropagation();
    event.preventDefault();
    if (busy !== "bind") cancel();
  }}>
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void search(); }}>
      <label className="block text-xs text-slate-300">{labels.query}<input dir="auto" className="yomi-field mt-2 w-full" value={query} autoFocus onChange={event => {
        setQuery(event.target.value);
        // The confirmation must always belong to the currently displayed query.
        setSelected(undefined);
        setResults([]);
        setSearched(false);
        setError("");
      }} readOnly={!!busy} /></label>
      <div className="flex flex-wrap gap-2"><button type="submit" aria-disabled={!!busy || !query.trim()} className="yomi-button yomi-button-secondary"><Search />{labels.search}</button><button type="button" disabled={busy === "bind"} onClick={cancel} className="yomi-button yomi-button-secondary">{labels.cancel}</button></div>
    </form>
    {error && <p role="alert" className="text-xs text-red-300">{error}</p>}
    {busy && <Waiting message={busy==="search"?"wait_tracker_search":"wait_saving"}/>}
    <div className="max-h-72 space-y-2 overflow-y-auto" role="group" aria-label={labels.results}>{results.map((work) => <button type="button" key={`${work.trackerId}:${String(work.remoteId)}`} aria-pressed={selected?.remoteId === work.remoteId} disabled={!!busy} onClick={() => { setSelected(work); setPrivateTrack(work.private); }} className={`flex w-full gap-3 rounded-lg border p-3 text-start ${selected?.remoteId === work.remoteId ? "border-yomi-jade bg-yomi-jade/10" : "border-white/10 bg-ink-900/30"}`}>
      <LibraryCover cache={false} src={trackerExternalUrl(work.coverUrl, backend.serverBaseUrl) || undefined} alt="" className="h-16 w-11 rounded object-cover" />
      <span className="min-w-0"><span className="block text-sm font-semibold text-slate-200" dir="auto">{work.title}</span><span className="mt-1 block text-xs text-slate-400">{labels.chaptersTotal} · {work.totalChapters ? work.totalChapters.toLocaleString(language) : labels.unknown} · {work.publishingType} · {work.publishingStatus}</span>{work.summary && <span className="mt-1 line-clamp-3 block text-xs text-slate-400">{work.summary}</span>}</span>
    </button>)}</div>
    {!busy && !error && searched && !results.length && <p className="text-xs text-slate-400">{labels.noMatches}</p>}
    {selected && <div className="space-y-3 rounded-lg border border-white/10 p-3"><p className="text-xs text-slate-300">{labels.selected} · <strong dir="auto">{selected.title}</strong></p>
      {supportsPrivate && <label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={privateTrack} disabled={!!busy} onChange={(event) => setPrivateTrack(event.target.checked)} />{labels.private}</label>}
      <button type="button" disabled={!!busy} onClick={() => void bind()} className="yomi-button yomi-button-primary">{labels.bind}</button>
    </div>}
  </div>;
}

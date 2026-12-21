import { useCollectionCopy } from "../../locales/collections/useCollectionCopy";
import { useDiscoverCopy } from "../../locales/discover/DiscoverCopy";
import { useTranslation } from "../../hooks/useTranslation";
import { currentAuthRevision, subscribeDesktopAuth, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { LIBRARY_SESSION_EVENT } from "../../api/suwayomi/librarySession";
import { useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { X } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { isMetadataSnapshot } from "../../api/suwayomi/libraryMetadata";
import { addLibraryEntry, assertLibraryEntryBackend, duplicateFingerprint, libraryInventoryKey, loadLibraryInventory, normalizedLibraryTitle, possibleLibraryDuplicates } from "../../components/library/libraryEntry";
import { useModalFocus } from "../../hooks/useModalFocus";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { verifySavedSearchLibrary } from "./savedSourceSearch";
import { collectionKey, sourceScope, suggestedCategories } from "./sourcePolicy";

export type Candidate = { id: number; title: string; sourceId: string; url:string; source?: {name:string} };
type Entry = { id: number; title: string; sourceId: unknown; source?: {name: string} | null };
type Outcome = { book: Candidate; result: "batchAdded" | "batchPresent" | "batchUnknown" | "batchReview" | "batchSkipped" };

function conflicts(book: Candidate, chosen: Candidate[], inventory: Entry[]) {
  const unique = new Map<number, Entry>([...chosen, ...inventory].map(item => [item.id, item]));
  return possibleLibraryDuplicates([...unique.values()], book);
}

export default function CatalogReview({ backend, sourceId, sourceName, books, defaults, close, saved, catalogKey }: {
  backend: ProgressBackend; sourceId: string | null; sourceName: string; books: Candidate[]; defaults: boolean;
  catalogKey: QueryKey; close: () => void; saved: (ids: number[], stale:boolean) => void;
}) {
  const { activeProfileId: profile, experience, updateExperience } = useSettingsStore();
  const mixed=sourceId===null;
  const {t, language}=useTranslation();
  const {copy, message}=useCollectionCopy();
  const catalog = useDiscoverCopy();
  const auth=useDesktopAuthRevision();
  const key = collectionKey(sourceScope(backend, profile), sourceId);
  const preference = mixed ? undefined : experience.sourceCollections[key];
  const client = useQueryClient();
  const [selected, setSelected] = useState<number[]>([]);
  const [draft, setDraft] = useState<number[] | null>();
  const [approved, setApproved] = useState<Record<number, string>>({});
  const [report, setReport] = useState<Outcome[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const running = useRef<AbortController>();
  const stop = useRef(false);
  const [progress, setProgress] = useState<number | "stopping">(0);
  useLayoutEffect(() => {
    const abort=()=>running.current?.abort();
    const verify=()=>{
      try { assertLibraryEntryBackend(backend); }
      catch { abort(); }
    };
    const unsubscribe=useSettingsStore.subscribe(state=>{
      if(state.activeProfileId!==profile)abort();
      else verify();
    });
    const authChange=subscribeDesktopAuth(abort);
    window.addEventListener(LIBRARY_SESSION_EVENT,verify);
    window.addEventListener("storage",verify);
    return ()=>{
      abort();unsubscribe();authChange();
      window.removeEventListener(LIBRARY_SESSION_EVENT,verify);
      window.removeEventListener("storage",verify);
    };
  }, [backend,profile,auth]);
  const modal = useModalFocus(true, () => { if (!busy) close(); });
  const done = useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{
    if(report && !busy) done.current?.focus({preventScroll:true});
  },[report,busy]);

  function check(signal: AbortSignal) {
    signal.throwIfAborted();
    if (auth!==currentAuthRevision() || useSettingsStore.getState().activeProfileId !== profile) throw new Error("Profile changed.");
    assertLibraryEntryBackend(backend);
  }
  async function categories(signal: AbortSignal) {
    check(signal);
    const sdk = createGraphqlClient(backend.serverBaseUrl + "/api/graphql", { libraryId: backend.libraryId ?? null, signal }, backend.isDemo ? "demo" : "live");
    const data = await sdk.GetCategories(undefined, undefined, AbortSignal.timeout(15000));
    check(signal);
    if (isMetadataSnapshot(data)) throw new Error("Reconnect to verify collections.");
    return data.categories.nodes.filter(c => c.id > 0).sort((a,b) => a.order - b.order);
  }
  const review = useQuery({
    queryKey: ["catalog-review", key, defaults, auth, mixed], gcTime: 0, retry: false, refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      await verifySavedSearchLibrary(backend);
      const [choices, inventory] = await Promise.all([categories(signal), defaults ? [] : loadLibraryInventory(backend, signal)]);
      check(signal);
      return { choices, inventory };
    },
  });
  const choices = review.data?.choices ?? [];
  const inventory = review.data?.inventory ?? [];
  const existing = new Set(inventory.map(b => b.id));
  const candidates = books.filter(b => !existing.has(b.id));
  // Give identical editions stable labels before selection. Only the existing
  // conflict review decides whether separate approval is required.
  const editionCounts = new Map<string, number>();
  for (const book of candidates) {
    const title = normalizedLibraryTitle(book.title);
    editionCounts.set(title, (editionCounts.get(title) ?? 0) + 1);
  }
  const chosen = candidates.filter(b => selected.includes(b.id));
  const suggestion = suggestedCategories(choices, preference);
  const ids = draft === null ? undefined : draft ?? (defaults && !preference ? undefined : suggestion);
  const approvedFor = (book: Candidate, items: Entry[]) => {
    const duplicates = conflicts(book, chosen, items);
    return !duplicates.length || approved[book.id] === duplicateFingerprint(duplicates);
  };

  async function submit() {
    if (running.current || !review.isSuccess || review.isFetching || (defaults && mixed)) return;
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    const confirmed: number[] = [];
    const outcomes: Outcome[] = [];
    stop.current = false;
    setBusy(true);
    setError(false);
    setProgress(0);
    const verifyChoices = async () => {
      const live = await categories(signal);
      if (ids?.some(id => !live.some(c => c.id === id && c.name === choices.find(old => old.id === id)?.name)))
        throw new Error("Collections changed.");
    };
    try {
      await verifySavedSearchLibrary(backend);
      await verifyChoices();
      check(signal);
      if (defaults) {
        const choice = choices.find(c => c.id === ids?.[0]);
        updateExperience(current => {
          const sourceCollections = { ...current.sourceCollections };
          if (ids == null) delete sourceCollections[key];
          else sourceCollections[key] = { id: choice?.id ?? 0, name: choice?.name ?? "" };
          return { sourceCollections };
        });
        close();
        return;
      }

      for (const book of chosen) {
        if (stop.current) break;
        setProgress(outcomes.length + 1);
        const fresh = await loadLibraryInventory(backend, AbortSignal.any([signal, AbortSignal.timeout(30000)]));
        check(signal);
        if (fresh.some(item => item.id === book.id)) {
          outcomes.push({book, result: "batchPresent"});
          continue;
        }
        if (!approvedFor(book, fresh)) {
          outcomes.push({book, result: "batchReview"});
          continue;
        }
        try {
          await verifyChoices();
          check(signal);
          if (stop.current) break;
          await addLibraryEntry(backend, book, ids ?? [], { profile, sourceId:book.sourceId, signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]), newOnly: true });
          if (ids?.length) {
            await verifyChoices();
            await verifySavedSearchLibrary(backend);
          }
          check(signal);
          confirmed.push(book.id);
          outcomes.push({book, result: "batchAdded"});
        } catch {
          outcomes.push({book, result: "batchUnknown"});
          check(signal);
        }
      }
    } catch {
      if (!signal.aborted) setError(true);
    } finally {
      if (!defaults) {
        if (signal.aborted) {
          void client.invalidateQueries({ queryKey: catalogKey, exact: true,refetchType:"none" });
          void client.invalidateQueries({queryKey:["global-search-batch"],refetchType:"none"});
          void client.invalidateQueries({queryKey:["source-browse"],refetchType:"none"});
        }
        else if (outcomes.length || stop.current) {
          for (const book of chosen.slice(outcomes.length)) outcomes.push({book, result: "batchSkipped"});
          setReport(outcomes);
          saved(confirmed, outcomes.some(o=>o.result!=="batchAdded"));
        }
        for (const queryKey of [["library"], ["library-entry-review"], ["library-duplicates"], ["manga"], libraryInventoryKey(backend)]) {
          void client.invalidateQueries({queryKey, refetchType: "none"});
        }
      }
      running.current = undefined;
      if (!signal.aborted) setBusy(false);
    }
  }

  const enabled = review.isSuccess && !review.isFetching && !busy && (defaults
    ? draft !== undefined || !preference || suggestion !== null
    : chosen.length > 0 && chosen.every(b => approvedFor(b, inventory)));
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-3 backdrop-blur-sm">
    <div {...modal} style={mixed && !report ? {maxWidth:850}:undefined} role="dialog" aria-modal="true" aria-labelledby="catalog-review-title" className="yomi-surface flex max-h-[90dvh] w-full max-w-xl flex-col gap-4 p-5">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="font-display text-2xl" id="catalog-review-title">
          {defaults ? catalog.defaults : report ? copy.batchResults : catalog.add}
        </h2><p dir="auto" className="truncate text-sm text-slate-400">{sourceName}</p></div>
        <button className="yomi-icon-button" disabled={busy} aria-label={t("close")} onClick={close}><X /></button>
      </header>
      <div key={report?"results":"choices"} className="min-h-0 space-y-4 overflow-auto overscroll-contain break-words text-sm">
        {report ? <>
          <p role="status">{message("batchCount", {added:report.filter(row => row.result === "batchAdded").length, total:report.length})}</p>
          {report.map(({book, result}) => <p key={book.id} className="break-words">{mixed && <bdi>{book.source?.name} · </bdi>}<bdi>{book.title}</bdi> (#{book.id}) · {copy[result]}</p>)}
          {report.some(row => row.result === "batchUnknown") && <p role="alert">{copy.batchRetry}</p>}
          {report.some(row => row.result === "batchReview") && <p>{copy.batchCompare}</p>}
        </> : review.isError ? <p role="alert">{copy.batchFailure}</p>
          : !review.data ? <p role="status">{copy.checking}</p> : defaults ? <>
            <p>{copy.batchDefaults}</p>
            <fieldset disabled={busy} className="collection-picker">
              {[{id:-1, name:copy.batchInherit}, {id:0, name:copy.batchNone}, ...choices].map(c =>
                <label key={c.id}><input type="radio" name="source-default" checked={ids !== null && c.id === (ids ? ids[0] ?? 0 : -1)}
                  onChange={() => setDraft(c.id === -1 ? null : c.id ? [c.id] : [])} />{c.name}</label>)}
            </fieldset>
          </> : <div className={mixed?"grid items-start gap-5 md:grid-cols-[1.45fr_1fr]":"space-y-4"}>
            <fieldset className="collection-picker min-w-0" disabled={busy}><legend>{mixed?t("global_pick"):copy.batchNew}</legend>
              {candidates.length > 0 ? <button className={isTauri() ? "yomi-text-link" : "yomi-text-link justify-self-start py-2"} onClick={() => {
                setSelected(chosen.length === candidates.length ? [] : candidates.map(b => b.id)); setApproved({});
              }}>{chosen.length === candidates.length ? copy.batchClear : copy.batchSelect}</button> : <p>{catalog.inLibrary}</p>}
              {candidates.map((book,index) => {
                const checked = selected.includes(book.id);
                const duplicates = checked ? conflicts(book, chosen, inventory) : [];
                const showId = duplicates.length > 0 || (editionCounts.get(normalizedLibraryTitle(book.title)) ?? 0) > 1;
                return <div key={book.id}>
                  {mixed && candidates[index-1]?.sourceId!==book.sourceId &&
                    <h3 className="pt-3 pb-1 font-semibold text-yomi-jade"><bdi>{book.source?.name}</bdi></h3>}
                  <label><input type="checkbox" checked={checked} onChange={() => {
                    setSelected(checked ? selected.filter(id => id !== book.id) : [...selected, book.id]);
                    setApproved({});
                  }} />{mixed && <span className="sr-only">{book.source?.name} · </span>}<bdi>{book.title}</bdi>{showId ? " (#" + book.id + ")" : ""}</label>
                  {!!duplicates.length && <div className="ml-5 border-l border-white/20 py-2 pl-3">
                    <p>{copy.duplicates} · {duplicates.map(b => b.title + " · " + (b.source?.name ?? (String(b.sourceId) === sourceId ? sourceName : t("lib_source") + " " + b.sourceId)) + " (#" + b.id + ")").join(", ")}</p>
                    <label><input type="checkbox" checked={approvedFor(book, inventory)}
                      onChange={e => setApproved({...approved, [book.id]: e.target.checked ? duplicateFingerprint(duplicates) : ""})} />
                      {message("batchEdition",{id:String(book.id)})}</label>
                  </div>}
                </div>;
              })}
            </fieldset>
            <fieldset disabled={busy} className={mixed?"collection-picker min-w-0 rounded-xl border border-white/10 p-3 md:sticky md:top-0 md:max-h-[55dvh] md:overflow-auto":"collection-picker"}><legend>{copy.batchCollections}</legend>
              {choices.map(c => <label key={c.id}><input type="checkbox" checked={!!ids?.includes(c.id)}
                onChange={e => setDraft(e.target.checked ? [...(ids ?? []), c.id] : (ids ?? []).filter(id => id !== c.id))} />{c.name}</label>)}
              {!ids?.length && <p>{copy.batchEmpty}</p>}
            </fieldset>
          </div>}
        {review.data && !report && suggestion === null && <p role="status">{copy.batchChanged}</p>}
        {error && <p role="alert">{copy.batchFailure}</p>}
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-3">
        {mixed && !busy && !report && <span className="me-auto self-center text-sm" role="status">{t("chapter_selected",{count:chosen.length})}</span>}
        {busy && <span role="status" className="me-auto text-sm">
          {progress === "stopping" ? copy.batchStopping : progress ? message("batchCheck",{index:progress,total:chosen.length}) : t("wait_saving")}
        </span>}
        {busy && !defaults && <button type="button" className="yomi-text-link" aria-disabled={progress === "stopping"} onClick={() => {
          if (stop.current) return;
          stop.current = true;
          setProgress("stopping");
        }}>{copy.batchStop}</button>}
        {!busy && <button ref={done} className="yomi-button yomi-button-secondary" onClick={close}>{t(report ? "chapter_selection_done" : "cancel")}</button>}
        {!report && !(busy && progress === "stopping") && <button type="button"
          className={busy ? "yomi-button yomi-button-secondary" : "yomi-button yomi-button-primary disabled:opacity-50"}
          aria-disabled={!enabled} disabled={!busy && !enabled} onClick={() => { if (enabled) void submit(); }}>
          {defaults ? copy.batchSave : copy.title+" ("+chosen.length.toLocaleString(language)+")"}
        </button>}
      </footer>
    </div>
  </div>;
}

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
type Outcome = { book: Candidate; result: "Added" | "Already in library" | "Not confirmed" | "Review again" | "Not attempted" };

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
  const {t}=useTranslation();
  const auth=useDesktopAuthRevision();
  const key = collectionKey(sourceScope(backend, profile), sourceId);
  const preference = mixed ? undefined : experience.sourceCollections[key];
  const client = useQueryClient();
  const [selected, setSelected] = useState<number[]>([]);
  const [draft, setDraft] = useState<number[] | null>();
  const [approved, setApproved] = useState<Record<number, string>>({});
  const [report, setReport] = useState<Outcome[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef<AbortController>();
  const stop = useRef(false);
  const [progress, setProgress] = useState("");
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
  if (mixed || !isTauri()) for (const book of candidates) {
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
    setError("");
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
        setProgress("Checking " + (outcomes.length + 1) + " of " + chosen.length);
        const fresh = await loadLibraryInventory(backend, AbortSignal.any([signal, AbortSignal.timeout(30000)]));
        check(signal);
        if (fresh.some(item => item.id === book.id)) {
          outcomes.push({book, result: "Already in library"});
          continue;
        }
        if (!approvedFor(book, fresh)) {
          outcomes.push({book, result: "Review again"});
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
          outcomes.push({book, result: "Added"});
        } catch {
          outcomes.push({book, result: "Not confirmed"});
          check(signal);
        }
      }
    } catch {
      if (!signal.aborted) setError("Couldn’t verify this library. Check your books and collections before trying again.");
    } finally {
      if (!defaults) {
        if (signal.aborted) {
          void client.invalidateQueries({ queryKey: catalogKey, exact: true,refetchType:"none" });
          void client.invalidateQueries({queryKey:["global-search-batch"],refetchType:"none"});
          void client.invalidateQueries({queryKey:["source-browse"],refetchType:"none"});
        }
        else if (outcomes.length || stop.current) {
          for (const book of chosen.slice(outcomes.length)) outcomes.push({book, result: "Not attempted"});
          setReport(outcomes);
          saved(confirmed, outcomes.some(o=>o.result!=="Added"));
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
          {defaults ? "Default collection" : report ? "Library results" : "Add books"}
        </h2><p className="truncate text-sm text-slate-400">{sourceName}</p></div>
        <button className="yomi-icon-button" disabled={busy} aria-label="Close review" onClick={close}><X /></button>
      </header>
      <div key={report?"results":"choices"} className="min-h-0 space-y-4 overflow-auto overscroll-contain break-words text-sm">
        {report ? <>
          <p role="status">{report.filter(row => row.result === "Added").length} of {report.length} added</p>
          {report.map(({book, result}) => <p key={book.id} className="break-words">{mixed && <bdi>{book.source?.name} · </bdi>}{book.title} (#{book.id}) · {result}</p>)}
          {report.some(row => row.result === "Not confirmed") && <p role="alert">Some books may already be in your library. Check their collections in Book Details before retrying.</p>}
          {report.some(row => row.result === "Review again") && <p>A similar book appeared. Reopen the list to compare editions.</p>}
        </> : review.isError ? <p role="alert">Couldn’t verify your library. Reconnect and reopen this list.</p>
          : !review.data ? <p role="status">Checking your library…</p> : defaults ? <>
            <p>Suggest a collection when adding books from this source on this device. You can change it before saving.</p>
            <fieldset disabled={busy} className="collection-picker">
              {[{id:-1, name:"Use library default"}, {id:0, name:"No collection"}, ...choices].map(c =>
                <label key={c.id}><input type="radio" name="source-default" checked={ids !== null && c.id === (ids ? ids[0] ?? 0 : -1)}
                  onChange={() => setDraft(c.id === -1 ? null : c.id ? [c.id] : [])} />{c.name}</label>)}
            </fieldset>
          </> : <div className={mixed?"grid items-start gap-5 md:grid-cols-[1.45fr_1fr]":"space-y-4"}>
            <fieldset className="collection-picker min-w-0" disabled={busy}><legend>{mixed?t("global_pick"):"New books on this page"}</legend>
              {candidates.length > 0 ? <button className={isTauri() ? "yomi-text-link" : "yomi-text-link justify-self-start py-2"} onClick={() => {
                setSelected(chosen.length === candidates.length ? [] : candidates.map(b => b.id)); setApproved({});
              }}>{chosen.length === candidates.length ? "Deselect all" : "Select all visible"}</button> : <p>All these books are already in your library.</p>}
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
                    <p>Possible duplicates · {duplicates.map(b => b.title + " · " + (b.source?.name ?? (String(b.sourceId) === sourceId ? sourceName : "Source " + b.sourceId)) + " (#" + b.id + ")").join(", ")}</p>
                    <label><input type="checkbox" checked={approvedFor(book, inventory)}
                      onChange={e => setApproved({...approved, [book.id]: e.target.checked ? duplicateFingerprint(duplicates) : ""})} />
                      Add edition #{book.id} anyway</label>
                  </div>}
                </div>;
              })}
            </fieldset>
            <fieldset disabled={busy} className={mixed?"collection-picker min-w-0 rounded-xl border border-white/10 p-3 md:sticky md:top-0 md:max-h-[55dvh] md:overflow-auto":"collection-picker"}><legend>Collections for selected books</legend>
              {choices.map(c => <label key={c.id}><input type="checkbox" checked={!!ids?.includes(c.id)}
                onChange={e => setDraft(e.target.checked ? [...(ids ?? []), c.id] : (ids ?? []).filter(id => id !== c.id))} />{c.name}</label>)}
              {!ids?.length && <p>No collection selected.</p>}
            </fieldset>
          </div>}
        {review.data && !report && suggestion === null && <p role="status">The saved collection changed or was removed. Review your choices.</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer className="flex flex-wrap justify-end gap-3">
        {mixed && !busy && !report && <span className="me-auto self-center text-sm" role="status">{t("chapter_selected",{count:chosen.length})}</span>}
        {busy && !defaults && <button className="yomi-text-link mr-auto" onClick={() => {
          stop.current = true;
          setProgress("Stopping…");
        }}>Stop after current book</button>}
        <button ref={done} className="yomi-button yomi-button-secondary" onClick={close} disabled={busy}>{t(report ? "chapter_selection_done" : "cancel")}</button>
        {!report && <button className="yomi-button yomi-button-primary disabled:opacity-50" disabled={!enabled} onClick={() => void submit()}>
          {busy ? progress || "Saving…" : defaults ? "Save default" : "Add to library (" + chosen.length + ")"}
        </button>}
      </footer>
    </div>
  </div>;
}

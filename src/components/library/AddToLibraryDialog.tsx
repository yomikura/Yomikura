import { useTranslation } from "../../hooks/useTranslation";
import { useCollectionCopy } from "../../locales/collections/useCollectionCopy";
import "./duplicateEditions.css";
import { collectionKey, sourceScope, suggestedCategories } from "../../features/browse/sourcePolicy";
import { isMetadataSnapshot } from "../../api/suwayomi/libraryMetadata";
import { CategoryDialog } from "../../features/library/CategoryDialog";
import { LibraryCover } from "./LibraryCover";
import { useId, useMemo, useState, useLayoutEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, BookOpen, Copy, Heart, Loader2, Plus, X } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import { fetchAllSources } from "../../api/library/fetchAllSources";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { useModalFocus } from "../../hooks/useModalFocus";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useFeedback } from "../ui/FeedbackProvider";
import { SourceMigrationModal } from "../source/SourceMigrationModal";
import { addLibraryEntry, assertLibraryEntryBackend, duplicateFingerprint, libraryInventoryKey, loadLibraryInventory, possibleLibraryDuplicates, type LibraryEntry } from "./libraryEntry";

export function AddToLibraryDialog({ mangaId, mangaTitle, onClose, onSaved }: {
  mangaId: number; mangaTitle: string; onClose: () => void; onSaved?: (added: number, removed?: number) => void;
}) {
  const { t } = useTranslation();
  const { copy, message } = useCollectionCopy();
  const { mockMode, connectionStatus, activeProfileId, experience } = useSettingsStore();
  const backend = useProgressBackend()!;
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const client = useQueryClient();
  const { notify } = useFeedback();
  const [approvedDuplicates, setApprovedDuplicates] = useState<string>();
  const [draft, setDraft] = useState<number[]>();
  const [editing, setEditing] = useState(false);
  const [migration, setMigration] = useState<{ original: LibraryEntry; mode: "copy" | "replace" }>();
  const [error, setError] = useState("");
  const connected = mockMode || connectionStatus === "connected";
  const titleId = useId();
  const reviewKey = ["library-entry-review", backend.key, backend.libraryId, activeProfileId, mangaId];
  const query = useQuery({ queryKey: reviewKey, enabled: connected, retry: false, refetchOnWindowFocus: false, staleTime: Infinity,
    queryFn: async ({ signal }) => {
      assertLibraryEntryBackend(backend);
      const [details, inventory, sources] = await Promise.all([
        sdk.GetMangaDetails({ id: mangaId }, undefined, signal), loadLibraryInventory(backend, signal), fetchAllSources(sdk, signal),
      ]);
      assertLibraryEntryBackend(backend);
      if (isMetadataSnapshot(details) || details.manga.id !== mangaId || details.manga.title !== mangaTitle) throw new Error(copy.titleChanged);
      return { manga: details.manga, inventory, sources: sources.sources.nodes };
    },
  });
  const choices = useQuery({
    queryKey: ["categories", backend.serverBaseUrl, backend.isDemo, backend.libraryId],
    enabled: connected,
    retry: false,
    queryFn: async ({ signal }) => {
      const result = await sdk.GetCategories(undefined, undefined, signal);
      if (isMetadataSnapshot(result)) throw new Error(copy.checkCollections);
      return result;
    },
  });
  const categories = (choices.data?.categories.nodes ?? []).filter(c => c.id > 0).sort((a, b) => a.order - b.order);
  const existing = query.data?.manga.categories.nodes.map(c => c.id).filter(id => id > 0) ?? [];
  const suggestion = experience.sourceCollections[collectionKey(sourceScope(backend, activeProfileId), query.data?.manga.sourceId)];
  const initial = existing.length ? existing : suggestedCategories(categories, suggestion);
  const selected = (draft ?? initial ?? []).filter(id => categories.some(c => c.id === id));
  const duplicates = possibleLibraryDuplicates(query.data?.inventory ?? [], { id: mangaId, title: mangaTitle });
  const showDuplicates = duplicates.length > 0 && approvedDuplicates !== duplicateFingerprint(duplicates);
  const operation = useRef<AbortController>();
  useLayoutEffect(() => () => operation.current?.abort(), []);
  const saving = useMutation({ mutationFn: async () => {
    assertLibraryEntryBackend(backend);
    operation.current = new AbortController();
    const { signal } = operation.current;
    const fresh = await loadLibraryInventory(backend, signal);
    signal.throwIfAborted();
    const latest = await choices.refetch({ throwOnError: true });
    if (isMetadataSnapshot(latest.data) || selected.some(id => !latest.data?.categories.nodes.some(c => c.id === id && c.name === categories.find(old => old.id === id)?.name)))
      throw new Error(copy.stale);
    assertLibraryEntryBackend(backend);
    const matches = possibleLibraryDuplicates(fresh, { id: mangaId, title: mangaTitle });
    if (matches.length && approvedDuplicates !== duplicateFingerprint(matches)) {
      client.setQueryData(reviewKey, (previous: typeof query.data) => previous && { ...previous, inventory: fresh });
      throw new Error(copy.similar);
    }
    return addLibraryEntry(backend, { id: mangaId, title: mangaTitle }, selected, {
      profile: activeProfileId, sourceId: String(query.data?.manga.sourceId), signal,
    });
  }, onSuccess: () => {
    void client.invalidateQueries({ queryKey: ["library"] }); void client.invalidateQueries({ queryKey: ["manga"] });
    void client.invalidateQueries({ queryKey: ["library-duplicates"] }); void client.invalidateQueries({ queryKey: libraryInventoryKey(backend) });
    void client.invalidateQueries({ queryKey: ["library-entry-review"] });
    onSaved?.(mangaId);
    notify(copy.added, "success"); onClose();
  }, onError: (value) => {
    // Only show messages authored by this dialog. A server exception can
    // contain private details, and an earlier membership write may have succeeded.
    const message = value instanceof Error ? value.message : "";
    setError(message === copy.stale || message === copy.similar ? message : copy.editFailed);
  } });
  const close = () => { if (!saving.isPending) onClose(); };
  const modal = useModalFocus(!migration && !editing, close);
  const focusChoice = useRef(false);
  useLayoutEffect(() => {
    if (showDuplicates || !focusChoice.current) return;
    focusChoice.current = false;
    const root = modal.ref.current;
    const field = root?.querySelector<HTMLElement>(".collection-picker legend");
    (root?.querySelector<HTMLElement>(".collection-picker input:enabled") ?? field)?.focus();
  }, [showDuplicates, modal.ref]);
  const sourceName = (id: unknown) => query.data?.sources.find((source) => String(source.id) === String(id))?.name ?? copy.unavailable;

  if (editing) return <CategoryDialog isOpen categories={categories} onClose={() => setEditing(false)} />;
  if (migration) return <SourceMigrationModal isOpen mangaId={migration.original.id} mangaTitle={migration.original.title} sourceName={sourceName(migration.original.sourceId)} originSource={migration.original.sourceId==null?undefined:String(migration.original.sourceId)} initialTarget={{ id: mangaId, title: mangaTitle,sourceId:query.data?.manga.sourceId==null?undefined:String(query.data.manga.sourceId) }} initialMode={migration.mode} onEditions={()=>setMigration(undefined)} onClose={(result) => {
    if (result) onSaved?.(result.targetId, result.mode === "replace" ? result.originalId : undefined);
    onClose();
  }} />;
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"><div {...modal} role="dialog" aria-modal="true" aria-labelledby={titleId} data-editions={showDuplicates || undefined} className="flex max-h-[85vh] w-full max-w-xl flex-col rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel text-slate-200">
    <header className="flex shrink-0 items-start justify-between gap-4 border-b border-white/10 pb-4"><div className="min-w-0 break-words"><h2 id={titleId} className="text-xl font-semibold text-white">{showDuplicates ? copy.duplicates : copy.title}</h2><p className="mt-2 text-sm text-slate-400" dir="auto">{mangaTitle}</p></div><button type="button" className="yomi-icon-button" onClick={close} disabled={saving.isPending} aria-label={copy.close}><X /></button></header>
    <div className="min-h-0 space-y-4 overflow-auto py-5">
      {!connected && <p role="status">{copy.reconnect}</p>}
      {connected && (query.isPending || choices.isPending) && <p role="status" className="flex items-center gap-2"><Loader2 className="animate-spin" />{copy.checking}</p>}
      {(query.isError || choices.isError) && <div role="alert"><p>{copy.failed}</p><button type="button" onClick={() => { void query.refetch(); void choices.refetch(); }} className="yomi-button yomi-button-secondary mt-3">{t("welcome_retry")}</button></div>}
      {connected && choices.data && query.data && (showDuplicates ? <>
        <p className="text-sm text-slate-300">{message("compare", { source: "\u2068" + sourceName(query.data.manga.sourceId) + "\u2069" })}</p>
        <div className="duplicate-editions">
        {duplicates.map((entry) => <article key={entry.id} aria-label={entry.title+" · "+sourceName(entry.sourceId)}><div className="flex gap-4"><LibraryCover cache={false} loading="lazy" className="h-28 w-[4.7rem] shrink-0 rounded-lg object-cover" src={entry.thumbnailUrl ? resolveBackendUrl(backend.serverBaseUrl, entry.thumbnailUrl) : "identity/missing-cover.webp"} alt="" /><div className="min-w-0"><h3 className="font-semibold text-white"><bdi>{entry.title}</bdi></h3><p className="mt-1 text-sm text-slate-400" dir="auto">{sourceName(entry.sourceId)}</p><p className="mt-1 text-xs text-slate-400">{entry.chapters?.totalCount == null ? copy.countUnknown : t(entry.chapters.totalCount === 1 ? "chapter_list_one" : "chapter_list_many", { count: entry.chapters.totalCount })}</p><Link to={`/manga/${entry.id}`} onClick={onClose} className="yomi-text-link mt-3 inline-flex items-center gap-2 text-sm"><BookOpen className="h-4 w-4" />{copy.entry}</Link></div></div><div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={() => setMigration({ original: entry, mode: "copy" })} className="yomi-button yomi-button-secondary"><Copy />{copy.copy}</button><button type="button" onClick={() => setMigration({ original: entry, mode: "replace" })} className="yomi-button yomi-button-secondary"><ArrowRightLeft />{copy.migrate}</button></div></article>)}
        </div>
        <p className="text-xs text-slate-400">{copy.choiceHint}</p>
      </> : <fieldset className="collection-picker">
        <legend tabIndex={-1}>{copy.choose}</legend>
        <p>{selected.length ? copy.multi : copy.fallback}</p>
        {suggestion && !existing.length && <p>{initial === null ? copy.changed : copy.suggested}</p>}
        {categories.map(category => <label key={category.id}>
          <input type="checkbox" checked={selected.includes(category.id)} disabled={saving.isPending || choices.isFetching}
            onChange={event => setDraft(event.target.checked ? [...selected, category.id] : selected.filter(id => id !== category.id))} />
          <span><bdi>{category.name}</bdi>{category.default && <small> · {copy.defaultName}</small>}</span>
        </label>)}
      </fieldset>)}
      {error && <p role="alert" className="text-sm text-slate-200">{error}</p>}
    </div>
    <footer className="flex shrink-0 flex-wrap justify-end gap-3 border-t border-white/10 pt-4">
      {connected && query.data && !showDuplicates && <button type="button"
        disabled={saving.isPending || !choices.isSuccess} className="yomi-text-link me-auto"
        onClick={() => { setDraft(selected); setEditing(true); }}>{copy.manage}</button>}
      <button type="button" onClick={close} disabled={saving.isPending} className="yomi-button yomi-button-secondary">{t("cancel")}</button>{connected && choices.isSuccess && (!choices.isFetching || saving.isPending) && query.data && !query.isError && (showDuplicates ? <button type="button" onClick={() => { focusChoice.current = true; setApprovedDuplicates(duplicateFingerprint(duplicates)); setError(""); }} className="yomi-button yomi-button-primary"><Plus />{copy.anyway}</button> : <button type="button" onClick={() => { if (!saving.isPending) saving.mutate(); }} aria-disabled={saving.isPending} aria-busy={saving.isPending} className="yomi-button yomi-button-primary">{saving.isPending ? <Loader2 className="animate-spin" /> : <Heart />}{copy.save}</button>)}</footer>
  </div></div>;
}

import { useMigrationCopy } from "../../locales/migration/useMigrationCopy";
import { useTranslation } from "../../hooks/useTranslation";
import "./migrationReview.css";
import { queryVariants, rankCandidates, titleKey } from "./migrationSearch";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { currentAuthRevision, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { LibraryCover } from "../library/LibraryCover";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { ThemedSelect } from "../ui/ThemedSelect";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle, Loader2, Search, X } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import { fetchAllSources } from "../../api/library/fetchAllSources";
import { FetchSourceMangaType, type FetchSourceMangaMutation } from "../../api/graphql/generated/graphql";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { invalidateChapterState } from "../../api/suwayomi/chapterState";
import { getErrorMessage } from "../../api/suwayomi/errors";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { canReplaceMigration, DEFAULT_MIGRATION_DATA, executeMangaMigration, MigrationError, prepareMangaMigration, type MigrationData, type MigrationResult, type MigrationReview, type ReviewedMigration } from "./mangaMigration";
import { MigrationReviewPanel } from "./MigrationReviewPanel";

type Target = { id: number; title: string; sourceId?:string };
export interface SourceMigrationModalProps {
  onEditions?: () => void;
  isOpen: boolean; onClose: (result?: MigrationResult) => void; mangaId: number; mangaTitle: string; sourceName: string;
  originSource?:string; initialTarget?: Target;
  initialMode?: "copy" | "replace";
  initialTargetSource?: string;
  onReview?: (plan: ReviewedMigration) => string | undefined;
}
type Phase = "search" | "results" | "preparing" | "review" | "executing" | "done" | "error";

export default function SourceMigrationDialog({ isOpen, onClose, onEditions, mangaId, mangaTitle, sourceName, originSource, initialTarget, initialMode = "copy", initialTargetSource = "", onReview }: SourceMigrationModalProps) {
  const { serverBaseUrl, mockMode } = useSettingsStore();
  const profile=useSettingsStore(state=>state.activeProfileId);
  const auth=useDesktopAuthRevision();
  const backend=useProgressBackend() ?? progressBackend(serverBaseUrl,mockMode);
  const pending=useRef<AbortController>();
  const [variants,setVariants]=useState(false);
  const [extra,setExtra]=useState("");
  const scope=JSON.stringify([profile,auth,backend.key,backend.libraryId]);
  const opened=useRef(scope);
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const queryClient = useQueryClient();
  const { t, language } = useTranslation();
  const { copy, message: format } = useMigrationCopy();
  const [phase, setPhase] = useState<Phase>("search");
  const [sourceId, setSourceId] = useState(initialTargetSource);
  const [query, setQuery] = useState(mangaTitle);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<NonNullable<FetchSourceMangaMutation["fetchSourceManga"]>["mangas"]>([]);
  const [target, setTarget] = useState<Target | undefined>(initialTarget);
  const [review, setReview] = useState<MigrationReview>();
  const [reviewMessage, setReviewMessage] = useState("");
  const [selected, setSelected] = useState(new Set<number>());
  const [replace, setReplace] = useState(false);
  const [data, setData] = useState<MigrationData>(DEFAULT_MIGRATION_DATA);
  const [result, setResult] = useState<MigrationResult>();
  const [failure, setFailure] = useState({ message: "", original: "unchecked" as "unchecked" | "unchanged" | "unknown" });
  const generation = useRef(0);
  const resultScroll=useRef(0);
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const detailId = useId();
  const busy = phase === "executing";
  const close = useCallback(() => { if (!busy) { pending.current?.abort(); generation.current += 1; onClose(result ?? undefined); } }, [busy, onClose, result]);

  const { data: sources, isLoading: loadingSources, isError: sourcesError, refetch: retrySources } = useQuery({
    queryKey: ["sources", backend.key, backend.libraryId,profile,auth], queryFn: ({ signal }) => fetchAllSources(sdk, signal), enabled: isOpen,
  });
  const prepare = useCallback(async (destination: Target, expectedSource?: string) => {
    if(scope!==opened.current || auth!==currentAuthRevision() || profile!==useSettingsStore.getState().activeProfileId)return;
    const request = ++generation.current;
    setTarget(destination); setPhase("preparing"); setData(DEFAULT_MIGRATION_DATA); setReplace(false);
    setReviewMessage("");
    try {
      const next = await prepareMangaMigration(backend, mangaId, destination.id, { expectedSourceTitle: mangaTitle, expectedTargetTitle:destination.title, expectedOrigin:originSource, expectedTargetSource: expectedSource??destination.sourceId });
      if (request !== generation.current) return;
      setReview(next);
      const matched = new Set(next.rows.filter((row) => row.status === "matched").map((row) => Number(row.source.id)));
      setSelected(matched);
      setReplace(initialMode === "replace" && canReplaceMigration(next, matched));
      setPhase("review");
    } catch (error) {
      if (request === generation.current) { setFailure(previous => ({ message: error instanceof MigrationError ? error.message : getErrorMessage(error, t), original: previous.original === "unknown" ? "unknown" : "unchecked" })); setPhase("error"); }
    }
  }, [backend, mangaId, mangaTitle, initialMode,profile,auth,originSource]);
  useEffect(() => {
    if (!isOpen) return;
    if (scope!==opened.current) {onClose();return;}
    generation.current += 1;
    setFailure({ message: "", original: "unchecked" });
    setPhase("search"); setSourceId(initialTargetSource); setQuery(mangaTitle); setReview(undefined); setResult(undefined); setReplace(false); setData(DEFAULT_MIGRATION_DATA); setSearching(false); setResults([]);
    if (initialTarget) void prepare(initialTarget);
    return () => { pending.current?.abort(); generation.current += 1; };
  }, [isOpen, mangaTitle, initialTarget?.id, initialTargetSource, prepare]);
  useEffect(() => {
    if (!isOpen || !dialog.current) return;
    const previous = document.activeElement as HTMLElement | null;
    dialog.current.focus();
    return () => previous?.focus();
  }, [isOpen]);
  useEffect(()=>{
    if(!isOpen || !dialog.current) return;
    if(phase==="results" && target) {
      const stage=dialog.current.querySelector<HTMLElement>(".transfer-stage");
      const choice=stage?.querySelector<HTMLElement>('[data-candidate="'+target.id+'"]');
      if(stage && choice){
        stage.scrollTop=resultScroll.current;
        choice.focus({preventScroll:true});
        return;
      }
    }
    if(dialog.current.contains(document.activeElement)) return;
    const queryField = phase==="search" ? dialog.current.querySelector<HTMLInputElement>("form input.yomi-field:enabled") : null;
    (queryField ?? dialog.current).focus({preventScroll:true});
  },[isOpen,phase]);
  const search = async () => {
    if(!query.trim() || !sourceId || searching)return;
    const request = ++generation.current;
    resultScroll.current=0;
    setTarget(undefined);
    const controller=new AbortController();pending.current=controller;setSearching(true);
    try {
      const terms=variants?queryVariants(query):[query.trim()];
      const found:typeof results=[];
      for(const term of terms) {
        if(request!==generation.current || profile!==useSettingsStore.getState().activeProfileId || auth!==currentAuthRevision())return;
        const response=await sdk.FetchSourceManga({input:{source:sourceId,page:1,type:FetchSourceMangaType.Search,
          query:(term+" "+extra.trim()).trim()}},undefined,AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]));
        found.push(...response.fetchSourceManga?.mangas??[]);
      }
      if (request===generation.current && !controller.signal.aborted && profile===useSettingsStore.getState().activeProfileId && auth===currentAuthRevision()) {
        setResults(rankCandidates(found,mangaTitle)); setPhase("results");
      }
    } catch (error) {
      if (request === generation.current) { setFailure(previous => ({ message: getErrorMessage(error, t), original: previous.original === "unknown" ? "unknown" : "unchecked" })); setPhase("error"); }
    } finally { if (request === generation.current) setSearching(false); }
  };
  const execute = async () => {
    if (!review || busy || scope!==opened.current) return;
    const mode = replace ? "replace" : "copy";
    if (onReview) {
      const message = onReview({ review, selected, mode, data });
      if (message) setReviewMessage(message);
      return;
    }
    setPhase("executing");
    try {
      const completed = await executeMangaMigration(review, selected, mode, data);
      setResult(completed); setPhase("done");
    } catch (error) {
      setFailure({ message: error instanceof MigrationError ? error.message : getErrorMessage(error, t), original: error instanceof MigrationError ? error.original : "unchanged" }); setPhase("error");
    } finally {
      void invalidateChapterState(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["library-duplicates"] });
      void queryClient.invalidateQueries({ queryKey: ["library-add-inventory"] });
      void queryClient.invalidateQueries({ queryKey: ["library-entry-review"] });
    }
  };
  if (!isOpen) return null;
  const canReplace = !!review && (data.chapters || data.categories) && canReplaceMigration(review, selected, data);

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
    <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={detailId} tabIndex={-1}
      data-transfer={phase} className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-2xl outline-none"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.defaultPrevented || event.nativeEvent.isComposing) return;
        if (event.key === "Escape") { event.preventDefault(); close(); }
        if (event.key !== "Tab") return;
        const items = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, a[href]') ?? [])].filter(item => item.getClientRects().length && item.tabIndex >= 0);
        const first = items[0], last = items[items.length - 1];
        if (!first) { event.preventDefault(); return; }
        if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) { event.preventDefault(); first.focus(); }
      }}>
      <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-white/5 pb-4">
        {phase==="review" && onEditions && <button type="button" className="yomi-button yomi-button-secondary me-3" onClick={onEditions}>{t("edition_back")}</button>}
        {phase==="review" && !!results.length && <button type="button" className="yomi-button yomi-button-secondary" onClick={()=>setPhase("results")}>{t("sample_results")}</button>}
        <div className="min-w-32 flex-1 break-words"><h2 id={titleId} className="text-base font-bold text-white room-migration-title">{copy.title}</h2><p id={detailId} className={phase==="review"?"sr-only":"mt-1 text-xs text-slate-400 break-words"}><bdi>{mangaTitle}</bdi> · <bdi>{sourceName}</bdi></p></div>
        <button type="button" aria-label={copy.close} disabled={busy} onClick={close} className="yomi-icon-button"><X className="h-5 w-5" /></button>
      </div>
      <div key={phase} className="transfer-stage min-h-0 flex-1 space-y-4 overflow-y-auto py-4 pe-1">
        {phase === "search" && <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void search(); }}>
          <label className="block text-xs font-semibold text-slate-400">{copy.source}
            <ThemedSelect aria-label={copy.source} value={sourceId} onValueChange={(value) => setSourceId(value)} disabled={searching || loadingSources} className="yomi-select mt-2 w-full">
              <option value="">{copy.choose}</option>
              {sources?.sources.nodes.filter((source) => source.extension?.isInstalled || String(source.id) === "0").map((source) => <option key={String(source.id)} value={String(source.id)}>{source.name}</option>)}
            </ThemedSelect>
          </label>
          {sourcesError && <p role="alert" className="text-xs text-red-300">{t("sources_unavailable")} <button type="button" onClick={() => void retrySources()} className="underline">{copy.retry}</button></p>}
          <label className="block text-xs font-semibold text-slate-400">{copy.query}<input dir="auto" value={query} onChange={(event) => setQuery(event.target.value)} disabled={searching} className="yomi-field mt-2 w-full" /></label>
          <label className="block text-sm">{copy.extra}<input dir="auto" className="yomi-field mt-2 w-full" value={extra} disabled={searching} onChange={e=>setExtra(e.target.value)}/></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={variants} disabled={searching} onChange={e=>setVariants(e.target.checked)}/>{copy.variants}</label>
          {variants && <p className="text-xs text-slate-300">{copy.max} · <bdi>{queryVariants(query).join(" · ")}</bdi></p>}
          {searching && <button type="button" className="yomi-text-link" onClick={()=>{generation.current++;pending.current?.abort();setSearching(false);}}>{copy.stop}</button>}
          <button type="submit" disabled={!sourceId || !query.trim() || searching} className="yomi-button yomi-button-primary w-full">{searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}{copy.search}</button>
        </form>}
        {phase === "results" && <div className="space-y-3">
          <div className="flex items-center justify-between gap-3"><p className="text-sm font-semibold text-slate-300">{copy.reviewPrompt}</p><button type="button" className="text-xs text-yomi-jade underline" onClick={() => setPhase("search")}>{copy.change}</button></div>
          <p className="text-xs text-slate-300">{copy.matchesHint}</p>
          {results.map((manga) => <button type="button" key={manga.id} data-candidate={manga.id} disabled={manga.id === mangaId} onClick={event=>{
            resultScroll.current=event.currentTarget.closest(".transfer-stage")?.scrollTop??0;
            void prepare({ id: manga.id, title: manga.title }, sourceId);
          }} className="flex w-full items-center gap-3 rounded-lg border border-white/10 bg-ink-950/40 p-3 text-start disabled:opacity-40">
            <LibraryCover cache={false} loading="lazy" src={manga.thumbnailUrl ? resolveBackendUrl(serverBaseUrl, manga.thumbnailUrl) : "identity/missing-cover.webp"} alt="" className="h-12 w-9 rounded-md object-cover" /><span className="text-sm text-slate-200"><bdi>{manga.title}</bdi>{manga.id === mangaId ? " (" + copy.current + ")" : ""}</span>
            {manga.id!==mangaId && titleKey(manga.title)===titleKey(mangaTitle) && <small aria-hidden="true">{copy.match}</small>}
          </button>)}
          {!results.length && <p className="p-6 text-center text-sm text-slate-400">{copy.empty}</p>}
        </div>}
        {(phase === "preparing" || phase === "executing") && <div role="status" className="flex flex-col items-center gap-3 py-10 text-center text-sm text-slate-300"><Loader2 className="h-8 w-8 animate-spin text-yomi-jade" /><p>{phase === "preparing" ? copy.preparing : copy.executing}</p><p className="max-w-md text-xs text-slate-400">{copy.rule}</p></div>}
        {phase === "review" && review && <>
          {reviewMessage && <p className="text-sm text-amber-200" role="alert">{reviewMessage}</p>}
          <MigrationReviewPanel sourceName={sourceName}
            targetName={sources?.sources.nodes.find(s=>String(s.id)===String(review.target.sourceId))?.name}
            review={review} selected={selected} onSelected={(next) => { setSelected(next); setReplace(false); }} replace={replace} onReplace={setReplace} canReplace={canReplace} data={data} onData={(next) => { setData(next); setReplace(false); }} onShowEntry={close}
            approveLabel={onReview ? copy.batch : undefined} onExecute={() => void execute()} onRefresh={() => void prepare({ id: review.target.id, title: review.target.title }, String(review.target.sourceId))} onSearch={() => setPhase("search")} />
        </>}
        {phase === "done" && result && <div className="space-y-4 py-6 text-center"><CheckCircle className="mx-auto h-10 w-10 text-yomi-jade" /><h3 className="text-base font-semibold text-white">{copy.done}</h3><p className="text-sm text-slate-300">{!!result.requested && <span>{language === "en" && result.requested === 1
          ? "1 offline save requested. Check Downloads for progress."
          : format("requests", { count: result.requested })} </span>}{result.mode === "copy" ? copy.kept : copy.replaced}</p><button type="button" onClick={close} className="yomi-button yomi-button-primary">{t("close")}</button></div>}
        {phase === "error" && <div role="alert" className="space-y-4 py-6 text-center"><AlertTriangle className="mx-auto h-9 w-9 text-amber-300" /><h3 className="text-base font-semibold text-white">{copy.attention}</h3><p className="text-sm text-slate-300">{failure.message}</p>{failure.original !== "unchecked" && <p className="text-xs text-slate-400">{failure.original === "unknown" ? copy.uncertain : copy.stopped}</p>}<div className="flex flex-wrap justify-center gap-3">{target && <button type="button" onClick={() => void prepare(target, initialTarget ? undefined : sourceId || undefined)} className="yomi-button yomi-button-secondary">{copy.refresh}</button>}<button type="button" onClick={() => setPhase("search")} className="yomi-button yomi-button-secondary">{copy.change}</button></div></div>}
      </div>
    </div>
  </div>;
}

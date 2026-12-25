import { useImportCopy } from "../../locales/imports/useImportCopy";
import { useTranslation } from "../../hooks/useTranslation";
import { useState, useLayoutEffect, useRef } from "react";
import { currentAuthRevision, useDesktopAuthRevision } from "../../api/suwayomi/desktopAuth";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderOpen, Upload, Loader2 } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { confirmedCopies, ImportSelectionError, validateImportSelection } from "./importValidation";
import { ChapterFolderImport } from "./ChapterFolderImport";

export default function LocalImportSection() {
  const { copy } = useImportCopy();
  const backend = useProgressBackend();
  const profile = useSettingsStore(state => state.activeProfileId);
  const auth=useDesktopAuthRevision();
  return backend ? <LocalImport key={JSON.stringify([profile, auth, backend.key, backend.libraryId])} backend={backend} profile={profile} auth={auth} /> : <section className="yomi-surface p-6">
    <h2 className="text-lg font-semibold text-white">{copy.heading}</h2>
    <p className="mt-2 text-sm text-slate-400">{copy.connect}</p>
  </section>;
}

function LocalImport({backend,profile,auth}:{backend:ProgressBackend;profile:string;auth:number}) {
  const {t}=useTranslation();
  const {copy}=useImportCopy();
  const client=useQueryClient();
  const queryKey=["managed-import-target",backend.key,backend.libraryId,profile,auth];
  // Both checks form a single result. A new verification retires the old
  // permission to copy, even when the path and all returned fields match.
  const destination=useQuery({
    queryKey, enabled:!backend.isDemo, retry:false, gcTime:0, structuralSharing:false,
    refetchOnWindowFocus:false,
    queryFn:async({signal})=>{
      const sdk=createGraphqlClient(backend.serverBaseUrl+"/api/graphql",{signal,libraryId:backend.libraryId??null},"live");
      const reportedPath=(await sdk.GetServerSettings()).settings?.localSourcePath??"";
      if(!isTauri() || !backend.libraryId)return {reportedPath,target:null};
      const {invoke}=await import("@tauri-apps/api/core");
      signal.throwIfAborted();
      const target=await invoke<{path:string;supportsEpub:boolean}|null>("get_local_import_target",{
        serverBaseUrl:backend.serverBaseUrl,reportedPath,
      });
      return {reportedPath,target};
    }
  });
  const checking=destination.fetchStatus!=="idle";
  const failed=destination.isError;
  const verified=destination.isSuccess ? destination.data.target : null;
  const localSourcePath=destination.data?.reportedPath??"";
  const serverDirectory=verified?.path || localSourcePath || t("shelf_missing");
  const current=()=>{
    const state=client.getQueryState(queryKey);
    return !!verified && state?.fetchStatus==="idle" && state.status==="success" && state.data===destination.data &&
      useSettingsStore.getState().activeProfileId===profile && currentAuthRevision()===auth;
  };
  if (backend.isDemo) return <section className="yomi-surface p-6"><h2 className="text-lg font-semibold text-white">{copy.heading}</h2><p className="mt-2 text-sm text-slate-400">{copy.demo}</p></section>;
  const instructions=<ol className="list-decimal space-y-2 ps-5">
    <li>{t("shelf_title_folder")}</li>
    <li>{t("shelf_archive")} <code dir="ltr">Manga Title/Chapter 02.5.cbz</code></li>
    <li>{t("shelf_images")} <code dir="ltr">Manga Title/Chapter 02/001.jpg</code></li>
  </ol>;
  return <section className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="local-import-heading">
    <h2 id="local-import-heading" className="flex items-center gap-2 text-lg font-semibold text-white"><FolderOpen className="h-5 w-5 text-yomi-jade" />{copy.heading}</h2>
    <p className="mt-2 text-sm text-slate-400">{t("shelf_format")}</p>
    {checking && <p role="status" className="mt-4 text-sm text-slate-400">{t("shelf_check")}</p>}
    {destination.isSuccess && !checking &&
      <div className="mt-4 rounded-lg border border-white/5 bg-ink-950/40 p-3 text-sm text-slate-300">
        <strong>{t("shelf_folder")}</strong><p dir="auto" className="mt-1 break-all font-mono text-xs">{serverDirectory}</p>
      </div>}
    {verified && <CopyForms key={JSON.stringify([localSourcePath,verified.path,verified.supportsEpub])}
      backend={backend} localSourcePath={localSourcePath} supportsEpub={verified.supportsEpub}
      checking={checking} current={current}/>}
    {!checking && !failed && <section className="mt-5 space-y-2 text-sm text-slate-300" aria-label={t("shelf_instructions")}>
      {verified ? <details>
        <summary className="cursor-pointer py-2 font-semibold">{t("shelf_manual")}</summary>
        {instructions}
      </details> : <><h3 className="font-semibold">{t("shelf_manual")}</h3>{instructions}</>}
    </section>}
    {failed && !checking && <p role="alert" className="mt-4 text-sm text-amber-200">{t("shelf_unverified")}</p>}
    <button type="button" className="yomi-button yomi-button-secondary mt-4"
      aria-disabled={checking} onClick={()=>{if(!checking)void destination.refetch({cancelRefetch:false})}}>
      {t("shelf_refresh")}
    </button>
  </section>;
}

function CopyForms({backend,localSourcePath,supportsEpub,checking,current}:{
  backend:ProgressBackend; localSourcePath:string; supportsEpub:boolean; checking:boolean; current:()=>boolean;
}) {
  const {copy,count}=useImportCopy();
  const [detail,setDetail]=useState("");
  const [mangaTitle, setMangaTitle] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [status, setStatus] = useState<"idle" | "importing" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const applyFiles = (files: File[]) => {
    if (!files.length) return;
    setDetail("");
    try { validateImportSelection(files, supportsEpub); setSelectedFiles(files); setMessage(""); setStatus("idle");
      if (!mangaTitle) setMangaTitle(files[0].name.replace(/\.[^.]+$/, "").replace(/[-_]ch(?:apter)?\s*\d+/i, "").trim());
    } catch (error) { setSelectedFiles([]); setStatus("error"); setDetail(error instanceof Error ? error.message : ""); setMessage(error instanceof ImportSelectionError ? copy[error.reason] : copy.archiveLimits); }
  };
  const importFiles = async (event: React.FormEvent) => {
    event.preventDefault(); if (!selectedFiles.length || !current() || !mangaTitle.trim() || status === "importing") return;
    const captured = backend; const title = mangaTitle.trim(); const files = selectedFiles; const reportedPath = localSourcePath;
    setStatus("importing"); setMessage(""); setDetail("");
    try {
      validateImportSelection(files, supportsEpub);
      const archives = [];
      for (const file of files) {
        const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
        if (!mounted.current) return;
        archives.push({ name: file.name, bytes });
      }
      const { invoke } = await import("@tauri-apps/api/core");
      await assertLibrarySession(captured.serverBaseUrl, captured.libraryId);
      if (!mounted.current) return;
      if (!current() || !captured.libraryId || !isSelectedLibrary(captured)) {
        setStatus("error"); setMessage(copy.changed); return;
      }
      const result = await invoke<{ imported: string[]; error: string | null }>("import_local_archives", { serverBaseUrl: captured.serverBaseUrl, reportedPath, title, archives });
      if (!mounted.current) return;
      const copied = confirmedCopies(files.map(file => file.name), result);
      if (copied === undefined || !current() || !isSelectedLibrary(captured)) {
        setStatus("error");
        setMessage(copy.unknown);
        return;
      }
      setSelectedFiles(files.slice(copied));
      setStatus(result.error ? "error" : "success");
      setMessage(count(result.error ? "partial" : "success", copied));
      if (result.error) setDetail(result.error);
      else setMangaTitle("");
    } catch (error) { if (mounted.current) { setStatus("error"); setMessage(copy.unknown); setDetail(String(error instanceof Error ? error.message : error)); } }
  };
  return <fieldset className="min-w-0" disabled={checking}>
    <form onSubmit={importFiles} className="mt-5 max-w-xl space-y-4">
      <p className="text-sm text-slate-400">{copy.limit} {supportsEpub ? copy.supported : copy.epub}</p>
      <label className="block text-sm text-slate-300">{copy.title}<input dir="auto" className="yomi-field mt-2 w-full" required value={mangaTitle} onChange={(event) => setMangaTitle(event.target.value)} disabled={status === "importing"} /></label>
      <label className="yomi-button yomi-button-secondary cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-4">{copy.archives}<input className="sr-only" type="file" multiple accept={supportsEpub ? ".cbz,.zip,.epub" : ".cbz,.zip"} disabled={status === "importing"} onChange={(event) => { applyFiles(Array.from(event.target.files ?? [])); event.currentTarget.value = ""; }} /></label>
      {selectedFiles.length > 0 && <p dir="auto" className="break-words text-xs text-slate-400">{selectedFiles.map((file) => file.name).join(", ")}</p>}
      <button type="submit" className="yomi-button yomi-button-primary" aria-disabled={status === "importing"} disabled={!selectedFiles.length || !mangaTitle.trim()}>{status === "importing" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}{status === "importing" ? copy.copying : copy.submit}</button>
    </form>
    {message && <p role={status === "error" ? "alert" : "status"} className={`mt-4 text-sm ${status === "error" ? "text-amber-200" : "text-slate-200"}`}>{message}</p>}
    {detail && <details className="mt-2 break-words text-xs"><summary>{copy.details}</summary><p dir="auto">{detail}</p></details>}
    <ChapterFolderImport backend={backend} reportedPath={localSourcePath} current={current} />
  </fieldset>;
}

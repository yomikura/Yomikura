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
import { validateImportSelection } from "./importValidation";
import { ChapterFolderImport } from "./ChapterFolderImport";

export default function LocalImportSection() {
  const backend = useProgressBackend();
  const profile = useSettingsStore(state => state.activeProfileId);
  const auth=useDesktopAuthRevision();
  return backend ? <LocalImport key={JSON.stringify([profile, auth, backend.key, backend.libraryId])} backend={backend} profile={profile} auth={auth} /> : <section className="yomi-surface p-6">
    <h2 className="text-lg font-semibold text-white">Local archive import</h2>
    <p className="mt-2 text-sm text-slate-400">Connect your library to import archives.</p>
  </section>;
}

function LocalImport({backend,profile,auth}:{backend:ProgressBackend;profile:string;auth:number}) {
  const {t,language}=useTranslation();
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
  if (backend.isDemo) return <section className="yomi-surface p-6"><h2 className="text-lg font-semibold text-white">Local archive import</h2><p className="mt-2 text-sm text-slate-400">Connect a server to import your archives. The demo sandbox contains sample titles.</p></section>;
  const instructions=<ol className="list-decimal space-y-2 ps-5">
    <li>{t("shelf_title_folder")}</li>
    <li>{t("shelf_archive")} <code dir="ltr">Manga Title/Chapter 02.5.cbz</code></li>
    <li>{t("shelf_images")} <code dir="ltr">Manga Title/Chapter 02/001.jpg</code></li>
  </ol>;
  return <section className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="local-import-heading">
    <h2 id="local-import-heading" className="flex items-center gap-2 text-lg font-semibold text-white"><FolderOpen className="h-5 w-5 text-yomi-jade" />{language==="en"?"Local archive import":t("shelf_dialog")}</h2>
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
  const [mangaTitle, setMangaTitle] = useState("");
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [status, setStatus] = useState<"idle" | "importing" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const mounted = useRef(false);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const applyFiles = (files: File[]) => {
    try { validateImportSelection(files, supportsEpub); setSelectedFiles(files); setMessage(""); setStatus("idle");
      if (!mangaTitle) setMangaTitle(files[0].name.replace(/\.[^.]+$/, "").replace(/[-_]ch(?:apter)?\s*\d+/i, "").trim());
    } catch (error) { setSelectedFiles([]); setStatus("error"); setMessage(error instanceof Error ? error.message : "Archive selection is invalid."); }
  };
  const importFiles = async (event: React.FormEvent) => {
    event.preventDefault(); if (!current() || !mangaTitle.trim() || status === "importing") return;
    const captured = backend; const title = mangaTitle.trim(); const files = selectedFiles; const reportedPath = localSourcePath;
    setStatus("importing"); setMessage("");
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
        throw new Error("The library changed. Choose the archives again.");
      }
      const result = await invoke<{ imported: string[]; error: string | null }>("import_local_archives", { serverBaseUrl: captured.serverBaseUrl, reportedPath, title, archives });
      if (!mounted.current) return;
      setSelectedFiles(files.filter((file) => !result.imported.includes(file.name)));
      setStatus(result.error ? "error" : "success");
      setMessage(result.error ? `${result.imported.length} archives copied and verified. ${result.error} Retry to copy the remaining archives.` : `${result.imported.length} archives copied and verified. Open the Local source to refresh the title.`);
      if (!result.error) setMangaTitle("");
    } catch (error) { if (mounted.current) { setStatus("error"); setMessage(String(error instanceof Error ? error.message : error)); } }
  };
  return <fieldset className="min-w-0" disabled={checking}>
    <form onSubmit={importFiles} className="mt-5 max-w-xl space-y-4">
      <p className="text-sm text-slate-400">A submitted copy can finish after you close this view. Up to 128 MiB per archive and 256 MiB per batch. {supportsEpub ? "Image-based EPUBs can be copied here." : "For EPUBs, extract the images into a chapter folder or make a CBZ."}</p>
      <label className="block text-sm text-slate-300">Manga title<input className="yomi-field mt-2 w-full" required value={mangaTitle} onChange={(event) => setMangaTitle(event.target.value)} disabled={status === "importing"} /></label>
      <label className="block text-sm text-slate-300">Archive files<input className="yomi-field mt-2 w-full" type="file" multiple accept={supportsEpub ? ".cbz,.zip,.epub" : ".cbz,.zip"} disabled={status === "importing"} onChange={(event) => { applyFiles(Array.from(event.target.files ?? [])); event.currentTarget.value = ""; }} /></label>
      {selectedFiles.length > 0 && <p className="text-xs text-slate-400">{selectedFiles.map((file) => file.name).join(", ")}</p>}
      <button type="submit" className="yomi-button yomi-button-primary" disabled={status === "importing" || !selectedFiles.length || !mangaTitle.trim()}>{status === "importing" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}{status === "importing" ? "Copying archives…" : "Import to Local source"}</button>
    </form>
    <ChapterFolderImport backend={backend} reportedPath={localSourcePath} current={current} />
    {message && <p role={status === "error" ? "alert" : "status"} className={`mt-4 text-sm ${status === "error" ? "text-amber-200" : "text-slate-200"}`}>{message}</p>}
  </fieldset>;
}

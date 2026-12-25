import { useImportCopy } from "../../locales/imports/useImportCopy";
import { confirmedCopies } from "./importValidation";
import { useLayoutEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { validatePageBlob } from "../../api/suwayomi/validatePageBlob";

const pageExtension = /\.(?:jpe?g|png|webp|gif|avif|bmp)$/i;
const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function imageChapter(files: File[], copy: ReturnType<typeof useImportCopy>["copy"]) {
  const pages = files.filter((file) => pageExtension.test(file.name));
  const folder = pages[0]?.webkitRelativePath.split("/")[0];
  if (!folder || pages.some((file) => file.webkitRelativePath !== `${folder}/${file.name}`)) {
    throw new Error(copy.badFolder);
  }
  const names = new Set(pages.map((page) => page.name.toLowerCase()));
  if (names.size !== pages.length) throw new Error(copy.duplicates);
  if (pages.length > 2000 || pages.reduce((bytes, page) => bytes + page.size, 0) > 128 * 1024 * 1024) {
    throw new Error(copy.size);
  }
  return { folder, pages: pages.sort((a, b) => naturalOrder.compare(a.name, b.name)) };
}

export function ChapterFolderImport({ backend, reportedPath, current }: { backend: ProgressBackend; reportedPath: string; current:()=>boolean }) {
  const { copy, count } = useImportCopy();
  const [selection, setSelection] = useState<ReturnType<typeof imageChapter>>();
  const [title, setTitle] = useState("");
  const [chapter, setChapter] = useState("");
  const [phase, setPhase] = useState<"ready" | "packing" | "copying">("ready");
  const [status, setStatus] = useState<{ message: string; error?: boolean; detail?: string }>();
  const transfer = useRef<AbortController>();
  useLayoutEffect(() => () => transfer.current?.abort(), []);

  const pickFolder = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.currentTarget.files ?? [])];
    event.currentTarget.value = "";
    if (!files.length) return;
    try {
      const next = imageChapter(files, copy);
      setSelection(next);
      setChapter(next.folder);
      setStatus(undefined);
    } catch (error) {
      setSelection(undefined);
      setStatus({ message: (error as Error).message, error: true });
    }
  };

  const importFolder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selection || !title.trim() || !chapter.trim() || transfer.current || !current()) return;
    const controller = new AbortController();
    transfer.current = controller;
    const { signal } = controller;
    let message = copy.invalid;
    setPhase("packing");
    setStatus(undefined);
    try {
      for (const page of selection.pages) await validatePageBlob(page, signal);
      const { createPageArchive } = await import("../../features/reader/pageArchive");
      const archive = await createPageArchive(selection.pages.map((blob) => ({ name: blob.name, blob })), signal);
      const { invoke } = await import("@tauri-apps/api/core");
      const bytes = new Uint8Array(await archive.arrayBuffer());
      message = copy.changed;
      await assertLibrarySession(backend.serverBaseUrl, backend.libraryId);
      signal.throwIfAborted();
      if (!current() || !isSelectedLibrary(backend)) throw new Error("The connected library changed. Choose the folder again.");
      const metadata = JSON.stringify({ serverBaseUrl: backend.serverBaseUrl, reportedPath, title: title.trim(), chapter: chapter.trim() })
        .replace(/[\u007f-\uffff]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
      message = copy.unknown;
      setPhase("copying");
      const result = await invoke<{ imported: string[]; error: string | null }>("import_local_image_chapter", bytes,
        { headers: { "x-yomikura-import-chapter": metadata } });
      if (!current() || !isSelectedLibrary(backend) ||
          confirmedCopies([chapter.trim()+".cbz"],result) !== 1) throw new Error(result?.error || "The copied chapter could not be confirmed.");
      setSelection(undefined);
      setChapter("");
      setStatus({ message: copy.copied });
    } catch (error) {
      const detail = String(error instanceof Error ? error.message : error);
      setStatus(signal.aborted ? { message: copy.cancelled } : { message, detail: detail !== message ? detail : undefined, error: true });
    } finally {
      transfer.current = undefined;
      setPhase("ready");
    }
  };

  return <details className="mt-5 border-t border-white/10 pt-4">
    <summary className="cursor-pointer text-sm font-semibold">{copy.folder}</summary>
    <form className="mt-4 max-w-xl space-y-4 text-sm text-slate-300" aria-label={copy.folder} onSubmit={importFolder}>
      <p>{copy.description}</p>
      <label className="yomi-button yomi-button-secondary cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-4">{copy.select}<input {...{ webkitdirectory: "" }} className="sr-only" type="file" disabled={phase !== "ready"} onChange={pickFolder} /></label>
      {selection && <p role="status"><bdi>{selection.folder}</bdi> · {count("count", selection.pages.length)}</p>}
      <label className="block">{copy.folderTitle}<input dir="auto" className="yomi-field mt-2 w-full" required value={title} onChange={(event) => setTitle(event.target.value)} disabled={phase !== "ready"} /></label>
      <label className="block">{copy.chapter}<input dir="auto" className="yomi-field mt-2 w-full" required value={chapter} onChange={(event) => setChapter(event.target.value)} disabled={phase !== "ready"} /></label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="yomi-button yomi-button-primary" disabled={!selection || !title.trim() || !chapter.trim() || phase !== "ready"}><Upload aria-hidden="true" />{phase === "packing" ? copy.packing : phase === "copying" ? copy.copyingChapter : copy.submitFolder}</button>
        {phase === "packing" && <button type="button" className="yomi-button yomi-button-secondary" onClick={() => transfer.current?.abort()}>{copy.cancel}</button>}
      </div>
      {status && <p role={status.error ? "alert" : "status"}>{status.message}</p>}
      {status?.detail && <details className="break-words"><summary>{copy.details}</summary><p dir="auto">{status.detail}</p></details>}
    </form>
  </details>;
}

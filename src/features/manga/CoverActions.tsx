import { useEditionCopy } from "../../locales/editions/useEditionCopy";
import { useEffect, useRef, useState } from "react";
import { Download, ImagePlus, RotateCcw } from "lucide-react";
import { changeCustomCover, CoverError, MAX_COVER_BYTES, COVER_FILE_TYPES, exportBookCover } from "./customBookCover";

const coverTypes = COVER_FILE_TYPES.split(",");

export default function CoverActions({ scope, book, title, source, custom }: {
  scope: string; book: number; title: string; source?: string; custom?: Blob;
}) {
  const { copy } = useEditionCopy();
  const [preview, setPreview] = useState<File>();
  const [url,setUrl] = useState("");
  useEffect(() => {
    if (!preview) return;
    const src = URL.createObjectURL(preview); setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [preview]);
  const feedback = useRef<HTMLParagraphElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const paste = useRef<HTMLButtonElement>(null);
  const clipboard = useRef(0);
  const controller = useRef<AbortController>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  useEffect(() => {
    const row = feedback.current;
    if (row?.parentElement?.contains(document.activeElement)) row.scrollIntoView({ block: "nearest" });
  }, [message]);
  useEffect(() => () => {
    clipboard.current++;
    controller.current?.abort();
  }, []);

  const perform = async (change: File | "reset" | "export", trigger?: HTMLButtonElement) => {
    if (controller.current) return;
    clipboard.current++;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setMessage(undefined);
    try {
      if (change === "export") {
        const saved = await exportBookCover(scope, title, source, custom, abort.signal);
        if (saved && !abort.signal.aborted) setMessage({ text: copy.exported });
      } else {
        const reset = change === "reset";
        await changeCustomCover(scope, book, reset ? undefined : change, abort.signal);
        if (!abort.signal.aborted) {
          if (trigger && (document.activeElement === document.body || document.activeElement === trigger)) edit.current?.focus();
          setPreview(undefined);
          setMessage({ text: reset ? copy.restored : copy.savedCover });
        }
      }
    } catch (error) {
      if (!abort.signal.aborted) {
        const text = change === "export" ? copy.offlineCover
          : error instanceof CoverError ? copy[error.reason] : copy.failedCover;
        setMessage({ text, error: true });
      }
    } finally {
      controller.current = undefined;
      if (!abort.signal.aborted) setBusy(false);
    }
  };

  return <div role="group" aria-label={copy.coverActions} className="yomi-cover-actions">
    <input ref={input} hidden type="file" aria-label={copy.imageFile} accept={COVER_FILE_TYPES} onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void perform(file);
    }} />
    <button ref={edit} type="button" className="yomi-button yomi-button-primary" aria-disabled={busy} onClick={() => { if (!busy) { clipboard.current++; input.current?.click(); } }}><ImagePlus aria-hidden="true" />{copy.editCover}</button>
    <button type="button" className="yomi-button yomi-button-secondary" disabled={busy || !source && !custom} onClick={() => void perform("export")}><Download aria-hidden="true" />{copy.downloadCover}</button>
    {custom && <button type="button" className="yomi-button yomi-button-secondary" aria-disabled={busy}
      onClick={event => void perform("reset",event.currentTarget)}><RotateCcw aria-hidden="true" />{copy.restoreCover}</button>}
    <button type="button" className="yomi-button yomi-button-secondary" disabled={busy}
      ref={paste}
      onPaste={event => {
        if (controller.current) return;
        clipboard.current++;
        const file = event.clipboardData.files[0];
        if (file && coverTypes.includes(file.type) && file.size <= MAX_COVER_BYTES) {
          setPreview(file); setMessage(undefined);
        } else setMessage({error:true,text:copy.pasteLimit});
      }} onClick={async event => {
        const request = ++clipboard.current;
        event.currentTarget.focus();
        try {
          const [item] = await navigator.clipboard.read();
          if (request !== clipboard.current) return;
          const type = item.types.find(mime => coverTypes.includes(mime));
          if (!type) throw new Error();
          const blob = await item.getType(type);
          if (request !== clipboard.current) return;
          if (blob.size > MAX_COVER_BYTES) throw new Error();
          setPreview(new File([blob],"cover",{type})); setMessage(undefined);
        } catch { if (request === clipboard.current) setMessage({error:true,text:copy.pasteHelp}); }
      }}>{copy.pasteCover}</button>
    {preview && <div className="w-full space-y-2">
      <img src={url} alt={copy.proposedCover} className="mx-auto max-h-40" />
      <button type="button" aria-disabled={busy} className="yomi-button yomi-button-primary" onClick={event=>void perform(preview,event.currentTarget)}>{copy.applyCover}</button>
      <button type="button" disabled={busy} className="yomi-text-link ml-3" onClick={() => {
        clipboard.current++;
        setPreview(undefined);
        setMessage(undefined);
        paste.current?.focus();
      }}>{copy.discardCover}</button>
    </div>}
    {message && <p ref={feedback} className="yomi-cover-action-status" role={message.error ? "alert" : "status"}>{message.text}</p>}
  </div>;
}

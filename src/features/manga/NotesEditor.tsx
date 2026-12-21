import { useNotesCopy } from "../../locales/notes/useNotesCopy";
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import { Bold, Italic, List, ListOrdered } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { acknowledgeBookNote, bookNoteScope, getBookNoteDraft, noteHasConflict, saveBookNoteDraft, type BookNoteDraft } from "./bookNoteStorage";
import { maxBookNoteLength, publishBookNote, readBookNote, sameNoteHeads, type BookNote } from "./bookNoteSync";

export default function NotesEditor({ backend, mangaId, title }: { backend: ProgressBackend; mangaId: number; title: string }) {
  const key = bookNoteScope(backend, mangaId, title);
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const [value, setValue] = useState("");
  const [base, setBase] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const {copy, message} = useNotesCopy();
  const [status, setMessage] = useState<keyof typeof copy>("loading");
  const syncing = useRef(false);
  const [conflict, setConflict] = useState<BookNote>();
  const editor = useRef<HTMLTextAreaElement>(null);
  // Restore the range in the same commit as the text, before the next input.
  const range = useRef<[number, number]>();
  useLayoutEffect(() => {
    const field = editor.current;
    if (range.current && field && document.activeElement === field) field.setSelectionRange(...range.current);
    range.current = undefined;
  });
  const latest = useRef<BookNoteDraft>();
  const writes = useRef<Promise<void>>(Promise.resolve());
  const alive = useRef(true);

  const persist = (draft: BookNoteDraft) => {
    const pending = writes.current.catch(() => undefined).then(() => saveBookNoteDraft(draft));
    writes.current = pending;
    return pending;
  };

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    void (async () => {
      const [local, remote] = await Promise.allSettled([getBookNoteDraft(key), readBookNote(sdk, mangaId)]);
      if (cancelled) return;
      const saved = local.status === "fulfilled" ? local.value : undefined;
      const server = remote.status === "fulfilled" ? remote.value : undefined;
      const current = server ? server.versions[0] ?? "" : null;
      if (saved?.pending) {
        latest.current = saved;
        setValue(saved.value);
        setBase(saved.base);
        setMessage("draft");
      } else {
        setValue(server && server.versions.length < 2 ? current ?? "" : saved?.value ?? current ?? "");
        setBase(current);
        setMessage(server ? "emptyHint" : "libraryUnavailable");
      }
      if (server && (server.versions.length > 1 || saved?.pending && noteHasConflict(saved, current ?? ""))) {
        setConflict(server);
        setMessage("review");
      }
      if (local.status === "rejected") setMessage("storage");
      setReady(true);
    })();
    return () => { cancelled = true; alive.current = false; };
  }, [key, mangaId, sdk]);

  const edit = (text: string) => {
    setValue(text);
    setMessage("saving");
    const draft = { key, value: text, base, pending: true, revision: crypto.randomUUID() };
    latest.current = draft;
    void persist(draft).then(() => {
      if (alive.current && latest.current?.revision === draft.revision) setMessage("saved");
    }).catch(() => { if (alive.current && latest.current?.revision === draft.revision) setMessage("failed"); });
  };

  const format = (action: "bold" | "italic" | "bullet" | "ordered") => {
    const field = editor.current;
    if (!field || !ready || busy) return;
    let { selectionStart: start, selectionEnd: end } = field;
    let nextStart: number, nextEnd: number, inserted: string;
    if (action === "bullet" || action === "ordered") {
      start = start > 0 ? value.lastIndexOf("\n", start - 1) + 1 : 0;
      const nextLine = value.indexOf("\n", end);
      end = nextLine < 0 ? value.length : nextLine;
      inserted = value.slice(start, end).split("\n").map((line, index) => {
        const content = line.replace(/^(?:- |\d+\. )/, "");
        return (action === "bullet" ? "- " : (index + 1) + ". ") + content;
      }).join("\n");
      nextStart = nextEnd = start + inserted.length;
    } else {
      const marker = action === "bold" ? "**" : "*";
      inserted = marker + value.slice(start, end) + marker;
      nextStart = start + marker.length;
      nextEnd = end + marker.length;
    }
    const next = value.slice(0, start) + inserted + value.slice(end);
    if (next.length > maxBookNoteLength) { setMessage("limit"); return; }
    range.current = [nextStart, nextEnd];
    edit(next);
    field.focus({ preventScroll: true });
  };

  const sync = async (reviewed?: { note: BookNote; text: string }) => {
    if (!ready || syncing.current) return;
    syncing.current = true;
    setBusy(true);
    setMessage("syncing");
    // Keep what the reader typed as the device draft until their selected
    // resolution is confirmed. A lost connection must not replace that draft.
    const draft = { key, value, base, pending: true, revision: crypto.randomUUID() };
    latest.current = draft;
    try {
      await persist(draft);
      try {
        const server = await readBookNote(sdk, mangaId);
        const current = server.versions[0] ?? "";
        if (reviewed ? !sameNoteHeads(reviewed.note, server) : server.versions.length > 1 || noteHasConflict(draft, current)) {
          if (alive.current) { setConflict(server); setMessage("review"); }
          return;
        }
        const chosen = reviewed?.text ?? value;
        const result = server.versions.length < 2 && current === chosen
          ? server : await publishBookNote(sdk, mangaId, chosen, server.heads);
        const acknowledged = await acknowledgeBookNote({ ...draft, value: chosen });
        if (acknowledged) latest.current = { ...draft, value: chosen, base: chosen, pending: false };
        if (alive.current) {
          if (acknowledged) { setBase(chosen); setValue(chosen); }
          const competing = result && (result.versions.length > 1 || result.versions[0] !== undefined && result.versions[0] !== chosen);
          setConflict(competing ? result : undefined);
          setMessage(competing ? "changed"
            : acknowledged ? "both" : "newer");
        }
      } catch {
        if (alive.current) setMessage("unconfirmed");
      }
    } catch {
      if (alive.current) setMessage("failed");
    } finally { syncing.current = false; if (alive.current) setBusy(false); }
  };

  return <div className="yomi-note-editor">
    <label className="sr-only" htmlFor={`note-${mangaId}`}>{message("forBook",{title})}</label>
    <div className="yomi-note-pad">
      <div className="yomi-note-formatting" role="group" aria-label={copy.format}>
        {([["bold",Bold],["italic",Italic],["bullet",List],["ordered",ListOrdered]] as const).map(([action,Icon]) => {
          const label = copy[action];
          return <button key={action} type="button" className="yomi-icon-button" aria-label={label}
            data-tooltip={label+" (Markdown)"} disabled={!ready || busy} onClick={() => format(action)}>
            <Icon aria-hidden="true" />
          </button>;
        })}
      </div>
      <textarea ref={editor} id={`note-${mangaId}`} dir="auto" rows={5} maxLength={maxBookNoteLength} disabled={!ready} readOnly={busy} value={value}
        onChange={(event) => edit(event.target.value)} placeholder={copy.hint} className="yomi-field" />
    </div>
    <div className="yomi-note-status">
      <p role="status">{copy[status]}</p>
      <button className="yomi-button yomi-button-primary" disabled={!ready} aria-disabled={busy} aria-busy={busy} onClick={() => void sync()}>{copy.sync}</button>
    </div>
    {conflict && <div className="yomi-note-conflict">
      <h3>{conflict.versions.length > 1 ? copy.versions : copy.server}</h3>
      {(conflict.versions.length ? conflict.versions : [""]).map((text, index) => <div key={text} className="space-y-2 pb-3">
        <p dir="auto" className="whitespace-pre-wrap break-words">{text || copy.empty}</p>
        <button className="yomi-button yomi-button-secondary" aria-disabled={busy} onClick={() => void sync({ note: conflict, text })}>
          {conflict.versions.length > 1 ? message("keep",{n:index+1}) : copy.use}
        </button>
      </div>)}
      <button className="yomi-button yomi-button-secondary" aria-disabled={busy} onClick={() => void sync({ note: conflict, text: value })}>
        {conflict.versions.length > 1 ? copy.keepLocal : copy.replace}
      </button>
    </div>}
  </div>;
}

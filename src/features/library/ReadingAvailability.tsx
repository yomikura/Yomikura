import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HardDrive, Server, X } from "lucide-react";
import { Link } from "react-router-dom";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { isDemoCacheRecord, type CachedChapter } from "../../api/suwayomi/offlineCache";
import { useTranslation } from "../../hooks/useTranslation";

type Target = { id: number | string; name: string; chapterNumber?: number; pageCount?: number; isDownloaded?: boolean };
type Props = { backend: ProgressBackend; copies: readonly CachedChapter[]; mangaId: number; title: string; chapter: Target };

// Inventory is evidence of a saved record, never a promise about the next
// edition or a successful decode. Do not fetch chapters just to decorate a card.
export function matchingCopies({ backend, copies, mangaId, title }: Omit<Props,"chapter">) {
  if (!backend.isDemo && !backend.libraryId) return [];
  return copies.filter(copy => copy.serverBaseUrl === backend.serverBaseUrl &&
    isDemoCacheRecord(copy) === backend.isDemo && (copy.libraryId || "") === (backend.libraryId || "") &&
    copy.mangaId === mangaId && copy.mangaTitle === title && copy.pageCount > 0 &&
    Array.isArray(copy.cachedUrls) && copy.cachedUrls.length === copy.pageCount &&
    copy.cachedUrls.every(url => typeof url === "string" && url.length > 0));
}

export function ReadingAvailability(props: Props) {
  const { chapter, title } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [limit, setLimit] = useState(0);
  const { t } = useTranslation();
  const copies = matchingCopies(props);
  const here = copies.some(copy => copy.id === Number(chapter.id) && copy.name === chapter.name &&
    (chapter.chapterNumber == null || copy.chapterNumber === chapter.chapterNumber) &&
    (!chapter.pageCount || chapter.pageCount === copy.pageCount));
  if (!here && !chapter.isDownloaded && !copies.length) return null;
  return <>
    <button className="room-availability" type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      {here || !chapter.isDownloaded ? <HardDrive aria-hidden="true" /> : <Server aria-hidden="true" />}
      {here ? "Saved in this browser" : chapter.isDownloaded ? "On server · Connection required" : "Other chapters saved here"}
    </button>
    {createPortal(<dialog className="room-inventory" ref={dialog} aria-labelledby={heading} onClose={() => setLimit(0)}
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <div>
        <header><h2 id={heading}>Reading availability</h2>
          <button type="button" className="yomi-icon-button" aria-label={t("close")} onClick={() => dialog.current?.close()}><X /></button>
        </header>
        <strong>{title}</strong>
        <p>{chapter.name} · {here ? "Saved here" : "No matching browser copy"}{chapter.isDownloaded && " · Saved on server"}</p>
        <p>Server copies need a connection. Clearing this site’s data can remove browser copies.</p>
        {!!copies.length && <details open={limit > 0} onToggle={event => setLimit(event.currentTarget.open ? 50 : 0)}>
          <summary>{copies.length} listed in this browser</summary>
          {limit > 0 && <ul>{copies.sort((a,b) => a.chapterNumber - b.chapterNumber).slice(0, limit).map(c =>
            <li key={c.cacheKey}>{c.name}{c.scanlator && " · " + c.scanlator}</li>)}</ul>}
          {limit > 0 && limit < copies.length && <button type="button" className="yomi-button yomi-button-secondary" onClick={() => setLimit(limit + 50)}>Show more chapters</button>}
        </details>}
        <Link className="yomi-button yomi-button-secondary" onClick={() => dialog.current?.close()} to="/downloads">{t("downloads")}</Link>
      </div>
    </dialog>, document.querySelector(".yomi-privacy-content") ?? document.body)}
  </>;
}

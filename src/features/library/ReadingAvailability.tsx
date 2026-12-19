import { isTauri } from "../../stores/useSettingsStore";
import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HardDrive, Server, X } from "lucide-react";
import { Link } from "react-router-dom";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { isDemoCacheRecord, type CachedChapter } from "../../api/suwayomi/offlineCache";
import { useTranslation } from "../../hooks/useTranslation";

type Target = { id: number | string; name: string; chapterNumber?: number; pageCount?: number; isDownloaded?: boolean; sourceOrder?: number; scanlator?: string | null };
type Props = { backend: ProgressBackend; copies: readonly CachedChapter[]; mangaId: number; title: string; chapter: Target; sequence?: readonly Target[] };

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

function matches(copy: CachedChapter | undefined, chapter: Target) {
  return copy && copy.id === Number(chapter.id) && copy.name === chapter.name &&
    (chapter.chapterNumber == null || copy.chapterNumber === chapter.chapterNumber) &&
    (chapter.sourceOrder == null || copy.sourceOrder === chapter.sourceOrder) &&
    (!("scanlator" in chapter) || (copy.scanlator ?? "") === (chapter.scanlator ?? "")) &&
    (!chapter.pageCount || chapter.pageCount === copy.pageCount);
}

// Never turn a sparse inventory or a filtered-out chapter into a range promise.
export function savedRun(copies: readonly CachedChapter[], start: Target, sequence: readonly Target[]) {
  const index = sequence.findIndex(row => row.id === start.id);
  if (index < 0) return [];
  const byId = new Map(copies.map(copy => [copy.id,copy]));
  const run: Target[] = [];
  for (const row of sequence.slice(index)) {
    const last = run[run.length - 1];
    if (last && (!Number.isSafeInteger(last.chapterNumber) || row.chapterNumber !== last.chapterNumber! + 1 ||
      last.sourceOrder == null || row.sourceOrder !== last.sourceOrder + 1)) break;
    if (!matches(byId.get(Number(row.id)),row)) break;
    run.push(row);
  }
  return run;
}

export function ReadingAvailability(props: Props) {
  const { chapter, title } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [limit, setLimit] = useState(0);
  const { t, language } = useTranslation();
  const desktop = isTauri();
  const copies = matchingCopies(props);
  const here = copies.some(copy => matches(copy, chapter));
  const run = here && props.sequence ? savedRun(copies,chapter,props.sequence) : [];
  const through = run.length > 1 ? t("offline_through",{chapter:run[run.length-1].chapterNumber!}) : "";
  if (!here && !chapter.isDownloaded && !copies.length) return null;
  return <>
    <button className="room-availability" type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      {here || !chapter.isDownloaded ? <HardDrive aria-hidden="true" /> : <Server aria-hidden="true" />}
      {through || (t(here ? (desktop ? "chapter_saved_on_device" : "saved_browser") : chapter.isDownloaded ? "saved_remote" : "saved_others"))}
    </button>
    {createPortal(<dialog className="room-inventory" ref={dialog} aria-labelledby={heading} onClose={() => setLimit(0)}
      onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <div>
        <header><h2 id={heading}>{t("inventory_title")}</h2>
          <button type="button" className="yomi-icon-button" aria-label={t("close")} onClick={() => dialog.current?.close()}><X /></button>
        </header>
        <strong><bdi>{title}</bdi></strong>
        {through && <p>{through} · {run.length.toLocaleString(language)} {t("reader_chapter_picker")}</p>}
        <p><bdi>{chapter.name}</bdi> · {t(here ? "inventory_here" : "inventory_missing")}{chapter.isDownloaded && " · "+t("chapter_downloaded_on_server")}</p>
        <p>{t("inventory_online")}{!desktop && " "+t("inventory_site")}</p>
        {!!copies.length && <details open={limit > 0} onToggle={event => setLimit(event.currentTarget.open ? 50 : 0)}>
          <summary>{t(desktop ? "on_device" : "saved_browser")} · {copies.length.toLocaleString(language)}</summary>
          {limit > 0 && <ul>{copies.sort((a,b) => a.chapterNumber - b.chapterNumber).slice(0, limit).map(c =>
            <li key={c.cacheKey}>{c.name}{c.scanlator && " · " + c.scanlator}</li>)}</ul>}
          {limit > 0 && limit < copies.length && <button type="button" className="yomi-button yomi-button-secondary" onClick={() => setLimit(limit + 50)}>{t("inventory_more")}</button>}
        </details>}
        <Link className="yomi-button yomi-button-secondary" onClick={() => dialog.current?.close()} to="/downloads">{t("downloads")}</Link>
      </div>
    </dialog>, document.querySelector(".yomi-privacy-content") ?? document.body)}
  </>;
}

import { SettingsLink } from "../../components/SettingsLink";
import { lazy, Suspense, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, Bookmark, Moon, Plus, Search, Sun, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { GetLibraryQuery } from "../../api/graphql/generated/graphql";
import { createGraphqlClient } from "../../api/graphql/client";
import { fetchReadingChapters } from "../../api/library/fetchReadingChapters";
import { resolveBackendUrl } from "../../api/suwayomi/pageUrls";
import { getProgressHeads } from "../../api/suwayomi/progressStorage";
import { BookLink } from "../../app/BookNavigation";
import { ReadingSpirit } from "../../components/Brand";
import { LibraryCover } from "../../components/library/LibraryCover";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useCoverAccent } from "../../hooks/useCoverAccent";
import { useTranslation } from "../../hooks/useTranslation";
import { useDownloadStore } from "../../stores/useDownloadStore";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { bookPolicy } from "../manga/chapterPolicy";
import { bookSequence } from "../reader/readerSequencePolicy";
import type { LibraryCardReading } from "./libraryCardReading";
import "./firstShelf.css";

const LocalImport = lazy(() => import("../../components/library/LocalImportSection"));
type Book = GetLibraryQuery["mangas"]["nodes"][number];

function Illustration({ discover = false }: { discover?: boolean }) {
  return <svg className="shelf-symbol" viewBox="0 0 64 66" stroke="currentColor" fill="none" strokeLinejoin="round" strokeLinecap="round" strokeWidth="1.65" aria-hidden="true">
    {discover ? <>
      <circle cx="32" cy="33" r="24" fill="currentColor" fillOpacity=".085"/>
      <path d="M32 5v11m0 34v11M4 33h11m34 0h11M17 18l4 4m22 22 4 4M17 48l4-4m22-22 4-4"/>
      <g className="needle">
      <path d="m44 20-7 18-17 8 7-18Z" fill="var(--ink-900)"/>
      <path d="m44 20-7 18-10-10Z" fill="currentColor"/>
      <circle cx="32" cy="33" r="2.4" fill="var(--ink-900)"/>
      </g>
      <path d="M54 5q0 5 5 5-5 0-5 5 0-5-5-5 5 0 5-5M9 48q0 5 5 5-5 0-5 5 0-5-5-5 5 0 5-5" fill="currentColor" strokeWidth=".6"/>
    </> : <>
      <path d="M6 48V18q0-3 3-3h13l6 6h24q3 0 3 3v25Z" fill="currentColor" fillOpacity=".12"/>
      <g transform="rotate(-10 30 26)">
      <path fill="var(--ink-900)" d="M13 9h24v33H13z"/>
      <path d="M18 10v30m5-25h9m-9 4h6"/>
      </g>
      <g transform="rotate(9 36 24)">
      <rect x="27" y="8" width="24" height="30" rx="2" fill="var(--ink-900)"/>
      <path d="M31 9v27m6-28v12l4-3 4 3V8" fill="currentColor" fillOpacity=".35"/>
      </g>
      <path d="M6 30q0-3 3-3h16l5 4h26q3 0 3 3l-3 20q-1 3-4 3H13q-3 0-4-3Z" fill="color-mix(in srgb,currentColor 10%,var(--ink-900))"/>
      <path d="M33 37v14m-7-7h14" strokeWidth="2.3"/>
    </>}
  </svg>;
}

function ImportDialog({ close }: { close: () => void }) {
  const {t}=useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog className="shelf-import" ref={ref} aria-label={t("shelf_dialog")} onCancel={close}>
    <button type="button" className="yomi-icon-button" aria-label={t("close")} onClick={close}><X aria-hidden="true" /></button>
    <Suspense fallback={<p role="status">{t("shelf_check")}</p>}><LocalImport /></Suspense>
    <footer>
      <p>{t("shelf_after")}</p>
      <Link className="yomi-button yomi-button-primary" to="/browse/0">{t("shelf_open")} <ArrowRight aria-hidden="true" /></Link>
    </footer>
  </dialog>;
}

function FeaturedBook({ book, reading }: { book: Book; reading?: LibraryCardReading }) {
  const { t } = useTranslation();
  const backend = useProgressBackend();
  const { serverBaseUrl, chapterPolicies, experience, coverDynamicTheme } = useSettingsStore();
  const cached = useDownloadStore(s => s.cachedChapterIds);
  const chapters = useQuery({
    queryKey: ["chapter", "first-shelf", backend?.key, backend?.libraryId, book.id, book.title],
    enabled: !!backend?.libraryId,
    retry: false,
    queryFn: async ({ signal }) => {
      const sdk = createGraphqlClient(serverBaseUrl.replace(/\/+$/, "") + "/api/graphql", { signal, libraryId: backend!.libraryId }, "live");
      return fetchReadingChapters(sdk, book.id, signal);
    },
  });
  const local = useQuery({
    queryKey: ["progress-local", backend?.key],
    queryFn: () => getProgressHeads(backend!), enabled: !!backend?.libraryId, retry: false,
  });
  const heads = new Map(local.data?.filter(h => h.chapter.mangaId === book.id &&
    h.chapter.mangaTitle === book.title && h.sequence > h.acknowledgedSequence).map(h => [h.chapter.chapterId, h]));
  const projected = chapters.data?.map(c => {
    const head = heads.get(c.id);
    const chapter = { ...c, uploadDate: String(c.uploadDate ?? "") };
    if (!head || head.chapter.chapterName !== c.name || head.chapter.chapterNumber !== c.chapterNumber) return chapter;
    return { ...chapter,
      isRead: head.dirtyFields?.includes("isRead") ? head.patch.isRead : c.isRead,
      lastPageRead: head.dirtyFields?.includes("lastPageRead") ? head.patch.lastPageRead : c.lastPageRead,
      isBookmarked: head.patch.isBookmarked ?? c.isBookmarked };
  });
  const policy = bookPolicy(chapterPolicies, backend ?? undefined, book.id);
  const eligible = bookSequence(chapters.isError || !local.isSuccess ? [] : projected ?? [], policy, cached, !experience.incognito && reading && !reading.isRead ? reading.chapterId : undefined);
  const saved = !experience.incognito && reading && !reading.isRead
    ? eligible.find(c => c.id === reading.chapterId && !c.isRead) : undefined;
  const unread = eligible.find(c => !c.isRead);
  const next = saved ?? unread ?? eligible[0];
  const resume = !!saved;
  const count=chapters.data?.length ?? book.chapters?.totalCount;
  const failed=chapters.isError || local.isError;
  const pending=chapters.isFetching || local.isFetching;
  const [retrying,setRetrying]=useState(false);
  const retryButton=useRef<HTMLButtonElement>(null);
  const retry=()=>{
    if(pending || retrying)return;
    setRetrying(true);
    if(chapters.isError)void chapters.refetch();
    if(local.isError)void local.refetch();
  };
  useLayoutEffect(()=>{
    if(!retrying || pending || chapters.isPending || local.isPending)return;
    const button=retryButton.current;
    if(!failed && button && document.activeElement===button)
      button.parentElement?.querySelector("a")?.focus();
    setRetrying(false);
  },[retrying,pending,failed,chapters.isPending,local.isPending]);
  const src = book.thumbnailUrl ? resolveBackendUrl(serverBaseUrl, book.thumbnailUrl) : undefined;
  const dynamic = coverDynamicTheme && !experience.pureBlack;
  const { color, sampleCover, sampleCoverBlob } = useCoverAccent(dynamic && src ? JSON.stringify([backend?.key, backend?.libraryId, book.id, src]) : undefined);
  return <section className="shelf-feature" style={color && dynamic ? { "--shelf-color": color } as CSSProperties : undefined}>
    <BookLink bookId={book.id} aria-label={book.title}>
      <LibraryCover bookId={book.id} src={src} alt="" onCoverBlob={sampleCoverBlob} onLoad={event => sampleCover(event.currentTarget)} />
    </BookLink>
    <div>
      <span className="shelf-kicker"><Bookmark aria-hidden="true" />{resume ? t("continue_reading") : t("shelf_first")}</span>
      <h2 dir="auto">{book.title}</h2>
      <p>{[book.author, book.genre?.slice(0, 2).join(" · "), count!=null && t(count===1?"update_chapter":"update_chapters",{count})].filter(Boolean).join(" · ")}</p>
      {!next && <p role="status">{t(pending ? "loading_chapters" : chapters.isError ? "wait_chapters_failed" :
        local.isError ? "shelf_progress" : chapters.isPending || local.isPending ? "transfer_wait" :
        projected?.length ? "shelf_filtered" : "shelf_none")}</p>}
      {next && <p><bdi>{next.name}</bdi>{resume && next.lastPageRead >= 0 && <> · {next.pageCount > next.lastPageRead
        ? t("page_position", { page: next.lastPageRead + 1, total: next.pageCount }) : t("page_number", { page: next.lastPageRead + 1 })}</>}</p>}
      <div className="shelf-actions">
        {(failed || retrying) && <button ref={retryButton} type="button" className="yomi-button yomi-button-primary" aria-disabled={pending || retrying}
          onClick={retry}>{t("retry")}</button>}
        {next && !chapters.isError && <Link className="yomi-button yomi-button-primary" to={`/reader/${next.id}`}>
          {resume ? t("resume_reading") : !unread ? t("read_again") : next.lastPageRead > 0 || eligible.some(c => c.isRead) ? t("continue_chapter") : t("start_reading")} <ArrowRight aria-hidden="true" />
        </Link>}
        <BookLink bookId={book.id} className="yomi-button yomi-button-secondary">{t("nav_details")}</BookLink>
      </div>
    </div>
  </section>;
}

export default function FirstShelf({ book, reading, tools }: {
  book?: Book; reading?: LibraryCardReading; tools: () => void;
}) {
  const { t, language } = useTranslation();
  const { setMockMode, setThemeMode, serverDataPath, managedLibraryProfileId, activeProfileId, showReadingSpirit } = useSettingsStore();
  const managed = isTauri() && !!serverDataPath && managedLibraryProfileId === activeProfileId;
  const [importing, setImporting] = useState(false);
  const discover = <Link className="shelf-route" to="/browse/sources" aria-label={t("discover_books")}>
    <Illustration discover /><span><b>{t("discover_books")}</b><small>{t("shelf_catalog")}</small></span><ArrowRight aria-hidden="true" />
  </Link>;
  const local = <button type="button" className="shelf-route" onClick={() => setImporting(true)}>
    <Illustration /><span><b>{t(managed?"shelf_import":"shelf_local")}</b>
      <small>{t(managed?"shelf_files":"shelf_remote")}</small></span><ArrowRight aria-hidden="true" />
  </button>;
  return <div className="yomi-library-page first-shelf">
    <header className="yomi-library-header">
      <h1>{t("library")}</h1>
      <div className="shelf-actions">
        <button type="button" className="yomi-icon-button" data-tooltip="" aria-label={t("shelf_light")} onClick={() => setThemeMode(document.documentElement.classList.contains("light-theme") ? "dark" : "light")}>
          <Sun className="shelf-sun" aria-hidden="true" />
          <Moon className="shelf-moon" aria-hidden="true" />
        </button>
        <button type="button" className="yomi-icon-button" data-tooltip="" aria-label={t("shelf_organize")} onClick={tools}><Search aria-hidden="true" /></button>
        <SettingsLink className="shelf-location" to="/settings/connection" data-tooltip={t("connection_settings")}>
          <i />{t(managed?"on_device":"connection")}<ArrowRight className="shelf-up" aria-hidden="true" />
        </SettingsLink>
      </div>
    </header>
    {book ? <div className="shelf-single">
      <FeaturedBook book={book} reading={reading} />
      <footer><span>{t("library_collection_one", { count: 1 })}</span><Link to="/browse/sources"><Plus aria-hidden="true" />{t("shelf_another")}</Link></footer>
    </div> : <section className="shelf-welcome">
      {showReadingSpirit && <div className="shelf-painting" aria-hidden="true"><ReadingSpirit /></div>}
      <h2>{language === "en" ? <>Your first story <em>awaits.</em></> : t("library_empty")}</h2>
      <p>{language === "en" ? "Choose a book to start your collection." : t("library_empty_detail")}</p>
      <div className="shelf-routes">{managed ? local : discover}{managed ? discover : local}</div>
      <div className="shelf-demo"><button type="button" onClick={() => setMockMode(true)}>{t("welcome_demo")} <ArrowRight className="shelf-up" aria-hidden="true" /></button></div>
    </section>}
    {importing && <ImportDialog close={() => setImporting(false)} />}
  </div>;
}

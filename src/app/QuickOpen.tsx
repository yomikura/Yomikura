import {interpolate,usePreferenceCopy} from "../locales/preferences/usePreferenceCopy";
import {useDestination} from "./BookNavigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { matchPath, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BookOpen, Compass, Library, Search, Settings, X, type LucideIcon } from "lucide-react";
import type { GetCategoriesQuery, GetLibraryQuery } from "../api/graphql/generated/graphql";
import { libraryInventoryKey } from "../api/suwayomi/backendIdentity";
import { metadataScope, readMetadata } from "../api/suwayomi/libraryMetadata";
import { settingEligibility, findSettings, SETTINGS_TAB_TRANSLATIONS } from "../components/settings/settingsSearchIndex";
import { librarySearch } from "../features/library/libraryFacets";
import { useModalFocus } from "../hooks/useModalFocus";
import { useProgressBackend } from "../hooks/useProgressSynchronization";
import { useTranslation } from "../hooks/useTranslation";
import { useDownloadStore } from "../stores/useDownloadStore";
import { isTauri, useSettingsStore } from "../stores/useSettingsStore";
import { desktopNav, settingsNav } from "./navigation";
import { quickOwner, stageQuickDraft } from "./quickDraft";
import "./QuickOpen.css";

type Books = GetLibraryQuery["mangas"]["nodes"];
type Result = { label: string; detail?: string; icon: LucideIcon; path: string; shortcut?: string;
  kind: "book" | "destination" | "setting" | "draft" | "complete"; section?: string };

export default function QuickOpen({ owner, close }: { owner: string; close: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  const modal = useModalFocus(true, close, field);
  const location = useLocation();
  const navigate = useNavigate();
  const resume=useDestination();
  const { t, language } = useTranslation();
  const p=usePreferenceCopy();
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState<string>();
  const text = query.trim();
  const lower = text.toLowerCase();
  const backend = useProgressBackend();
  const { serverBaseUrl, mockMode, activeProfileId, experience, connectionStatus } = useSettingsStore();
  const client = useQueryClient();
  const current = owner === quickOwner();
  const online = mockMode || connectionStatus === "connected";
  const inventory = useQuery<{ mangas: { nodes: Books } }>({
    queryKey: libraryInventoryKey(serverBaseUrl, mockMode, backend?.libraryId, activeProfileId),
    enabled: false,
  });
  const categories = client.getQueryData<GetCategoriesQuery>(["categories", serverBaseUrl, mockMode, backend?.libraryId]);
  // Only consult the active query cache or a saved snapshot. Typing never runs a source search.
  const saved = useQuery({
    queryKey: ["quick-inventory", owner], networkMode: "always", gcTime: 0, retry: false,
    enabled: current && !mockMode && !!backend?.libraryId && !inventory.data,
    queryFn: async () => {
      const scope = metadataScope(serverBaseUrl, backend?.libraryId);
      const [books, cats] = await Promise.all([readMetadata<Books>(scope, "library"), readMetadata<GetCategoriesQuery>(scope, "categories")]);
      return { books, cats };
    },
  });
  const books = inventory.data?.mangas.nodes ?? saved.data?.books;
  const cats = categories ?? saved.data?.cats;
  const copies = useDownloadStore(s => s.cachedChapters);
  const matches = useMemo(() => {
    if (!text || !books) return [];
    const test = librarySearch(text, cats?.categories.nodes);
    const local = experience.downloadedOnly ? new Set(copies.map(c => c.mangaId)) : null;
    const rank = (title: string) => title.toLowerCase() === lower ? 0 : title.toLowerCase().startsWith(lower) ? 1 : 2;
    return books.filter(book => (!local || book.downloadCount || String(book.sourceId) === "0" || local.has(book.id)) && test(book))
      .sort((a, b) => rank(a.title) - rank(b.title) || a.title.localeCompare(b.title) || a.id - b.id);
  }, [text, lower, books, cats, copies, experience.downloadedOnly]);

  const catalog = matchPath("/browse/:sourceId", location.pathname) && !["/browse/sources", "/browse/search", "/browse/extensions", "/browse/extension-repos"].includes(location.pathname);
  const results: Result[] = [];
  [...desktopNav, settingsNav].forEach(({ label, icon, path }, index) => {
    const title = t(label);
    if (!text || title.toLowerCase().includes(lower) || label.includes(lower)) {
      results.push({ kind: "destination", path, icon, label: title, shortcut: index < desktopNav.length ? "Alt " + (index + 1) : undefined });
    }
  });
  if (text) {
    const facet = /(?:^|\s)(-?)(genre|collection):([^\s"|]*)$/i.exec(query);
    if (facet) {
      const type = facet[2].toLowerCase();
      const names = type === "collection" ? cats?.categories.nodes.map(c => c.name) : books?.flatMap(b => b.genre ?? []);
      const needle = facet[3].toLowerCase();
      const prefix = query.slice(0, query.length - facet[3].length);
      for (const name of new Set(names)) {
        const normalized = name.toLowerCase();
        if (!normalized.startsWith(needle) || normalized === needle || name.includes("|")) continue;
        const completed = prefix + JSON.stringify(name) + " ";
        if (completed.length <= 500) results.push({ kind: "complete", label: name, detail: interpolate(p.complete,{field:type==="genre"?t("lib_genre"):t("lib_collection")}), icon: Search, path: completed });
        if (results.length >= 4) break;
      }
    }
    for (const book of matches.slice(0, 6)) {
      results.push({ kind: "book", path: "/manga/" + book.id, label: book.title, icon: BookOpen,
        detail: [book.author, book.source?.name || (book.sourceId != null ? t("lib_source")+" "+book.sourceId : t("library"))].filter(Boolean).join(" · ") });
    }
    for (const item of findSettings(text, t, isTauri(), settingEligibility(useSettingsStore.getState(),isTauri()),p).slice(0, 4)) {
      results.push({ kind: "setting", label: item.label, section: item.section, icon: Settings,
        detail: item.id ? t("settings") + " · " + t(SETTINGS_TAB_TRANSLATIONS[item.section]) : t("settings"),
        path: "/settings/" + item.section + (item.id ? "#" + item.id : "") });
    }
    results.push({ kind: "draft", label: p.filterLibrary, icon: Library, path: "/library", detail: p.useFilters });
    if (catalog && online) {
      results.push({ kind: "draft", label: p.reviewSource, detail: p.keepFilters, icon: Compass, path: location.pathname + location.search });
    } else if (online) {
      results.push({ kind: "draft", label: p.reviewDiscover, icon: Compass, detail: p.chooseSources,
        path: location.pathname === "/browse/search" || location.pathname === "/browse" ? location.pathname : "/browse/sources" });
    }
  }
  // A late snapshot must not change the action under the keyboard cursor.
  const key = (item: Result) => item.kind + item.path;
  const active = Math.max(0, results.findIndex(item => key(item) === choice));
  const optionId = (index: number) => "quick-option-" + index;
  useLayoutEffect(() => {
    document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" });
  }, [active, text]);
  useEffect(() => { if (!current) close(); }, [current, close]);
  useEffect(() => {
    const style = document.body.style;
    const previous = style.overflow;
    style.overflow = "hidden";
    return () => { style.overflow = previous; };
  }, []);

  function choose(item: Result) {
    if (owner !== quickOwner() || document.querySelector(".yomi-privacy-curtain")) return;
    if (item.kind === "complete") {
      setChoice(undefined);
      setQuery(item.path);
      field.current?.focus();
      return;
    }
    flushSync(close);
    const state = item.kind === "draft" ? stageQuickDraft(text, owner)
      : item.kind === "book" ? { bookList: location.pathname }
      : item.path.startsWith("/settings") ? { settingsBackdrop: location.pathname.startsWith("/settings") ? undefined : location, settingsSectionFocus: item.section }
      : undefined;
    const target=item.kind==="destination"?resume(item.path):undefined;
    navigate(target?.to??item.path, { state:state??target?.state });
  }

  if (!current) return null;
  return <div className="quick-shade" onClick={e => { if (e.currentTarget === e.target) close(); }}>
    <div {...modal} className="quick-open" role="dialog" aria-modal="true" aria-label="Quick Open"
      onKeyDown={e => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        modal.onKeyDown(e);
      }}>
      <header>
        <Search aria-hidden="true" />
        <input dir="auto" ref={field} role="combobox" aria-expanded="true" aria-controls="quick-results"
          aria-activedescendant={optionId(active)} aria-autocomplete="list" aria-label="Quick Open" autoComplete="off" spellCheck={false}
          placeholder={p.quickHint} maxLength={500} value={query}
          onChange={e => { setQuery(e.target.value); setChoice(undefined); }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing || e.keyCode === 229 || e.altKey || e.metaKey || e.ctrlKey) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setChoice(key(results[(active + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length]));
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (!e.repeat) choose(results[active]);
            }
          }} />
        <button className="yomi-icon-button" aria-label={p.quickClose} onClick={close}><X /></button>
      </header>
      <div className="quick-summary" role="status" aria-live="polite">
        {!text ? p.go : <>
          {results.length===1?p.singleSuggestion:interpolate(p.suggestions,{n:results.length.toLocaleString(language)})}
          {" · "}
          {books ? matches.length===1?p.singleBook:interpolate(p.bookCount,{n:matches.length.toLocaleString(language)})
            : saved.isFetching ? p.looking : p.load}
        </>}
      </div>
      <div id="quick-results" role="listbox" aria-label={p.quickResults}>
        {results.map((item, index) => <div key={key(item)} id={optionId(index)} role="option" aria-selected={index === active}
          onMouseDown={e => e.preventDefault()} onClick={() => choose(item)}>
          <item.icon aria-hidden="true" />
          <span><bdi>{item.label}</bdi>{item.detail && <small dir="auto">{item.detail}</small>}</span>
          {item.shortcut ? <kbd>{item.shortcut}</kbd> : <ArrowRight aria-hidden="true" />}
        </div>)}
      </div>
      <footer><span>↑ ↓ {p.navigate}</span><span>Enter {p.open}</span><span>Esc {t("close")}</span></footer>
    </div>
  </div>;
}

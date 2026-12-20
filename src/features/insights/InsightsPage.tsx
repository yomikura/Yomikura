import {useDesktopAuthRevision} from "../../api/suwayomi/desktopAuth";
import {BookLink,useBookListView} from "../../app/BookNavigation";
import "./readingStats.css";
import { useInsightsCopy } from "../../locales/insights/useInsightsCopy";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { createGraphqlClient } from "../../api/graphql/client";
import { collectLibraryPages } from "../../api/library/collectLibraryPages";
import { fetchAllLibrary } from "../../api/library/fetchAllLibrary";
import { getCachedChapters } from "../../api/suwayomi/offlineCache";
import { isMetadataSnapshot } from "../../api/suwayomi/libraryMetadata";
import { useProgressBackend } from "../../hooks/useProgressSynchronization";
import { useTranslation } from "../../hooks/useTranslation";
import { nextFilterChoice, type FilterChoice } from "../../stores/experiencePreferences";
import { availabilityCounts, deviceChapterCounts } from "../library/downloadAvailability";
import { calendarDays, calendarKeyboardDay, libraryStatistics, localCalendarDay, releaseEstimate, shiftCalendarMonth, type InsightBook, type StatisticsBook } from "./libraryInsights";
import { readReadingTime, readingTimeScope, READING_TIME_CHANGED, setReadingTimeEnabled, useReadingTimeEnabled } from "./readingTime";
type Backend = NonNullable<ReturnType<typeof useProgressBackend>>;

export default function InsightsPage({ embedded = false }: { embedded?: boolean }) {
  const { t } = useTranslation();
  const { copy } = useInsightsCopy();
  const backend = useProgressBackend();
  const { pathname } = useLocation();
  const profile=useSettingsStore(s=>s.activeProfileId);
  const auth=useDesktopAuthRevision();
  const calendar = pathname === "/upcoming" && !embedded;
  if (!backend) return <div className={embedded ? undefined : "yomi-workspace"}>
    {!embedded && <h1>{calendar ? t("nav_upcoming") : t("statistics")}</h1>}
    <p>{copy.connect}</p>
  </div>;
  return <LibraryInsights key={JSON.stringify([backend.key,backend.libraryId,profile,auth,calendar])} account={JSON.stringify([profile,auth])} backend={backend} calendar={calendar} embedded={embedded} />;
}
function LibraryInsights({ backend, calendar, embedded, account }: { account:string; backend: Backend; calendar: boolean; embedded: boolean }) {
  const { t } = useTranslation();
  const { copy } = useInsightsCopy();
  const sdk = useMemo(() => createGraphqlClient(`${backend.serverBaseUrl}/api/graphql`, { libraryId: backend.libraryId ?? null }, backend.isDemo ? "demo" : "live"), [backend]);
  const library = useQuery({
    queryKey: ["library", backend.serverBaseUrl, backend.isDemo, backend.libraryId, calendar ? "calendar" : "statistics",account],
    queryFn: async ({ signal }) => {
      const budget = AbortSignal.any([signal, AbortSignal.timeout(20000)]);
      if (!calendar) return { kind: "statistics" as const, books: await fetchAllLibrary(sdk, { inLibrary: { equalTo: true } }, budget) };
      const books = await collectLibraryPages(async (after) => (await sdk.GetLibraryInsights({ after }, undefined, budget)).mangas);
      return { kind: "calendar" as const, books };
    },
    staleTime: 60000,
    retry: false,
  });
  const time = !calendar && <ReadingTime scope={readingTimeScope(backend)} />;
  return <div className={embedded ? "yomi-settings-insights" : "yomi-workspace room-insights"}>
    <header className={embedded ? "mb-3 flex justify-end" : "yomi-workspace-head"}>
      {!embedded && <h1>{calendar ? t("nav_upcoming") : t("statistics")}</h1>}
      <button type="button" className="yomi-icon-button shrink-0" disabled={library.isFetching} aria-label={copy.refresh} onClick={() => void library.refetch()}><RefreshCw aria-hidden="true" className={library.isFetching ? "animate-spin" : ""} /></button>
    </header>
    {!embedded && <nav className="mb-6 flex gap-5 text-sm" aria-label={copy.navigation}><Link className="yomi-text-link" aria-current={calendar ? "page" : undefined} to="/upcoming">{t("release_calendar")}</Link><Link className="yomi-text-link" aria-current={!calendar ? "page" : undefined} to="/statistics">{t("statistics")}</Link></nav>}
    {library.isPending ? <p role="status">{t("wait_library")}</p> : library.isError ? <div className="yomi-surface p-6" role="alert"><p>{t("insights_load_failed")}</p><button className="yomi-button yomi-button-secondary mt-4" onClick={() => void library.refetch()}>{t("retry")}</button></div> : library.data.kind === "calendar" ? <ReleaseCalendar books={library.data.books} sdk={sdk} backendKey={backend.key} account={JSON.stringify([backend.libraryId,account])} /> : <ReadingStatistics books={library.data.books} backend={backend} />}
    {time}
  </div>;
}
function ReadingStatistics({ books, backend }: { books: StatisticsBook[]; backend: Backend }) {
  const { language, copy, message } = useInsightsCopy();
  const stats = useMemo(() => libraryStatistics(books), [books]);
  const snapshot = isMetadataSnapshot(books);
  const device = useQuery({ queryKey: ["library-insights-device", backend.key, backend.libraryId], queryFn: () => getCachedChapters(backend.serverBaseUrl, backend.isDemo, backend.libraryId ?? "", true), retry: false });
  const local = useMemo(() => deviceChapterCounts(device.data ?? []), [device.data]);
  const availability = availabilityCounts(books, local);
  const copies = books.reduce((total, book) => total + (local.get(String(book.id)) ?? 0), 0);
  type Count = [string, number | string];
  const shelves: Count[] = [
    [copy.books, stats.books],
    [copy.started, stats.started],
    [copy.reading, stats.reading],
    [copy.completed, stats.caughtUp],
    [copy.finished, stats.completed],
  ];
  const chapters: Count[] = [
    [copy.read, stats.read],
    [copy.unread, stats.unread],
    [copy.available, stats.chapters],
  ];
  const deviceCount = (count: number) => device.isError ? copy.unavailable : device.isPending ? "…" : count;
  const saved: Count[] = [
    [copy.serverBooks, snapshot ? copy.unavailable : availability["smart:on_server"]],
    [copy.deviceBooks, deviceCount(availability["smart:on_device"])],
    [copy.server, snapshot ? copy.unavailable : stats.downloaded],
    [copy.device, deviceCount(copies)],
  ];
  const tracking: Count = [copy.tracking, stats.unknownTracking ? stats.tracked.toLocaleString(language) + " · " + message("unknown", { count: stats.unknownTracking }) : stats.tracked];
  const genres = [...stats.genres].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], language)).slice(0, 10);
  const format = (n: number | string) => typeof n === "number" ? n.toLocaleString(language) : n;
  const metric = ([label, value]: Count) => <div key={label}><dt>{label}</dt><dd>{format(value)}</dd></div>;
  const bar = ([label, value]: [string, number]) => <div key={label}>
    <dt dir="auto">{label}</dt>
    <dd>{format(value)}
      <span aria-hidden="true" className="reading-bar"><i style={{ width: value / stats.books * 100 + "%" }} /></span>
    </dd>
  </div>;
  const fraction = stats.chapters ? stats.read / stats.chapters : null;
  // Only an exact zero or completion should ever appear as 0% or 100%.
  const percent = fraction === null ? "—" : fraction > 0 && fraction < .01 ? "<1%"
    : fraction > .99 && fraction < 1 ? ">99%" : fraction.toLocaleString(language, { style: "percent" });
  const peak = Math.max(...stats.progress);
  return <div className="reading-stats">
    {snapshot && <p role="status">{copy.snapshot}</p>}
    <section className="reading-balance" aria-labelledby="chapter-balance">
      <div className="reading-ring" role="img" aria-label={fraction === null ? copy.none : message("percent", { value: percent })}>
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="45" />
          {!!fraction && <circle cx="50" cy="50" r="45" pathLength="100" strokeDasharray={fraction * 100 + " 100"} />}
        </svg>
        <strong>{percent}</strong>
      </div>
      <div>
        <h2 id="chapter-balance">{fraction === null ? copy.none : copy.progress}</h2>
        <dl>{chapters.map(metric)}</dl>
      </div>
    </section>
    <div className="reading-charts">
      <section aria-labelledby="progress-title">
        <h2 id="progress-title">{copy.bins}</h2>
        {peak ? <dl className="reading-columns" aria-label={copy.binsLabel}>
          {["0–24%", "25–49%", "50–74%", "75–99%", "100%"].map((label, index) => {
            const count = stats.progress[index];
            return <div key={label}>
              <dt>{label}</dt>
              <dd>{format(count)}<i aria-hidden="true" style={{ height: count / peak * 100 + "%" }} /></dd>
            </div>;
          })}
        </dl> : <p>{copy.empty}</p>}
        {stats.unlisted > 0 && <p>{copy.unlisted} · {format(stats.unlisted)}</p>}
      </section>
      <section aria-labelledby="genres-title">
        <h2 id="genres-title">{copy.genres}</h2>
        {genres.length ? <>
          <dl className="reading-genres">{genres.slice(0, 5).map(bar)}</dl>
          {genres.length > 5 && <details>
            <summary>{copy.more} ({format(genres.length - 5)})</summary>
            <dl className="reading-genres">{genres.slice(5).map(bar)}</dl>
          </details>}
        </> : <p>{stats.books ? copy.noGenres : copy.addBooks}</p>}
      </section>
      <section aria-labelledby="shelf-breakdown">
        <h2 id="shelf-breakdown">{copy.shelf}</h2>
        <dl className="reading-counts">{[...shelves, tracking].map(metric)}</dl>
      </section>
      <section aria-labelledby="copies-title">
        <h2 id="copies-title">{copy.copies}</h2>
        <dl className="reading-counts">{saved.map(metric)}</dl>
      </section>
    </div>
    <details>
      <summary>{copy.how}</summary>
      <p>{copy.explain}</p>
    </details>
  </div>;
}

function ReadingTime({ scope }: { scope?: string }) {
  const enabled = useReadingTimeEnabled();
  const { language, copy } = useInsightsCopy();
  const [error, setError] = useState(false);
  const key = ["reading-time", scope];
  const query = useQuery({ queryKey: key, queryFn: () => readReadingTime(scope!), enabled: !!scope, retry: false });
  const client = useQueryClient();
  useEffect(() => {
    if (!scope) return;
    const refresh = () => { void client.invalidateQueries({ queryKey: ["reading-time", scope] }); };
    window.addEventListener(READING_TIME_CHANGED, refresh);
    return () => window.removeEventListener(READING_TIME_CHANGED, refresh);
  }, [client, scope]);
  if (!scope) return null;
  const seconds = Math.floor((query.data ?? 0) / 1000);
  const duration = new Intl.NumberFormat(language, { style: "unit", unit: "minute", unitDisplay: "long" });
  return <section className="yomi-surface mb-6 p-5" aria-labelledby="reading-time-title">
    <h2 className="font-display text-xl" id="reading-time-title">{copy.time}</h2>
    <p data-reading-seconds={seconds} className="my-2 text-lg font-medium">{query.isError ? copy.unavailable : query.isPending ? "…" : seconds > 0 && seconds < 60 ? copy.short : duration.format(Math.floor(seconds / 60))}</p>
    <label className="flex items-center gap-3"><input type="checkbox" checked={enabled} onChange={(event) => {
      try { setReadingTimeEnabled(event.target.checked); setError(false); }
      catch { setError(true); }
    }} />{copy.record}</label>
    <p className="mt-2 text-sm text-slate-400">{copy.pause}</p>
    {error && <p role="alert">{copy.saveError}</p>}
  </section>;
}
function ReleaseCalendar({ books, sdk, backendKey, account }: { account:string; books: InsightBook[]; sdk: ReturnType<typeof createGraphqlClient>; backendKey: string }) {
  const client = useQueryClient();
  const { t } = useTranslation();
  const { language, copy, message } = useInsightsCopy();
  const dates = useMemo(() => ({
    weekday: new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" }),
    full: new Intl.DateTimeFormat(language, { dateStyle: "full", timeZone: "UTC" }),
    short: new Intl.DateTimeFormat(language, { month: "short", day: "numeric", timeZone: "UTC" }),
    interval: new Intl.NumberFormat(language, { style: "unit", unit: "day", unitDisplay: "long" }),
  }), [language]);
  const [today,setToday]=useState(()=>localCalendarDay(Date.now()));
  useEffect(()=>{
    const refresh=()=>setToday(localCalendarDay(Date.now()));
    const timer=setInterval(refresh,60000);
    window.addEventListener("focus",refresh);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",refresh);};
  },[]);
  const profile=useSettingsStore(s=>s.activeProfileId);
  const [history,remember]=useBookListView({cursor:today,selected:null as number|null,week:false,limit:24,filters:{} as Record<number,FilterChoice>},
    JSON.stringify([profile,backendKey,account]));
  const [week,setWeek]=useState(history.week);
  const [cursor, setCursor] = useState(history.cursor);
  const [selected, setSelected] = useState<number | null>(history.selected), [limit, setLimit] = useState(history.limit), [filters, setFilters] = useState(history.filters);
  useLayoutEffect(()=>remember({week,cursor,selected,limit,filters}),[week,cursor,selected,limit,filters]);
  const weekStart=cursor-((new Date(cursor).getUTCDay()+6)%7)*86400000;
  const days=week ? Array.from({length:7},(_,index)=>weekStart+index*86400000) : calendarDays(new Date(cursor).getUTCFullYear(),new Date(cursor).getUTCMonth());
  const grid = useRef<HTMLDivElement>(null), filterSummary = useRef<HTMLElement>(null);
  const moveFocus = useRef(false);
  const date = new Date(cursor), year = date.getUTCFullYear(), month = date.getUTCMonth();
  const monthStart = Date.UTC(year, month, 1), nextMonth = Date.UTC(year, month + 1, 1);
  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${cursor}"]`)?.focus();
  }, [cursor]);

  const goTo = (day: number, focus = false) => {
    if (day === cursor && focus) {grid.current?.querySelector<HTMLButtonElement>("[data-day=\""+day+"\"]")?.focus();return;}
    if (day < monthStart || day >= nextMonth || !focus || week && (day<weekStart || day>=weekStart+7*86400000)) setSelected(null);
    moveFocus.current = focus;
    setCursor(day);
  };
  const categories = [...new Map(books.flatMap((book) => book.categories.nodes).map((item) => [item.id, item])).values()];
  const activeFilters = categories.filter((item) => filters[item.id] === "include" || filters[item.id] === "exclude");
  const include = activeFilters.filter((item) => filters[item.id] === "include").map((item) => item.id), exclude = activeFilters.filter((item) => filters[item.id] === "exclude").map((item) => item.id);
  const candidates = books.filter((book) => ["ONGOING", "PUBLISHING_FINISHED"].includes(book.status) && (!include.length || book.categories.nodes.some((item) => include.includes(item.id))) && !book.categories.nodes.some((item) => exclude.includes(item.id))).sort((a, b) => a.title.localeCompare(b.title));
  const considered = candidates.slice(0, limit);
  const estimates = useQuery({ queryKey: ["release-estimates", backendKey, account, considered.map((book) => book.id)], queryFn: async ({ signal }) => {
    type Sample = Awaited<ReturnType<typeof sdk.GetReleaseSample>>["chapters"]["nodes"];
    const results: { book: InsightBook; chapters: Sample | null }[] = new Array(considered.length); let next = 0;
    await Promise.all(Array.from({ length: Math.min(3, considered.length) }, async () => { for (;;) {
      const index = next++; if (index >= considered.length) return; signal.throwIfAborted(); const book = considered[index];
      try {
        const data = await client.fetchQuery({ queryKey: ["release-sample", backendKey, account, book.id], queryFn: ({ signal: inner }) => sdk.GetReleaseSample({ id: book.id }, undefined, AbortSignal.any([signal, inner, AbortSignal.timeout(15000)])), staleTime: 3600000, retry: false });
        results[index] = { book, chapters: data.chapters.nodes };
      } catch { signal.throwIfAborted(); results[index] = { book, chapters: null }; }
    } })); return results;
  }, retry: false });
  const rows = (estimates.data ?? []).map(({ book, chapters }) => ({ book, estimate: chapters && releaseEstimate(chapters), error: !chapters }));
  const failures = rows.filter(row => row.error).length;
  const overdue = rows.filter(row => row.estimate?.overdue).length;
  const irregular = rows.filter(row => !row.estimate && !row.error).length;
  const retry = useRef<HTMLButtonElement>(null);
  const result = useRef<HTMLSpanElement>(null);
  const returnFocus = useRef(false);
  useLayoutEffect(() => {
    if (!estimates.isFetching && returnFocus.current) {
      returnFocus.current = false;
      if (!failures && document.activeElement === document.body) result.current?.focus();
    }
  }, [estimates.isFetching, failures]);
  const events = new Map<number, number>();
  for (const row of rows) if (row.estimate && !row.estimate.overdue) events.set(row.estimate.date, (events.get(row.estimate.date) ?? 0) + 1);
  const matching = rows.filter((row) => row.estimate && !row.estimate.overdue && (selected !== null ? row.estimate.date === selected : week ? row.estimate.date>=weekStart && row.estimate.date<weekStart+7*86400000 : row.estimate.date >= monthStart && row.estimate.date < nextMonth));
  return <>
    <p className="mb-4 max-w-3xl text-sm leading-6 text-slate-400">{copy.hint}</p>
    {categories.length > 0 && <div className="mb-5 text-sm text-slate-300">
      <details><summary ref={filterSummary} className="cursor-pointer">{copy.filter}</summary>
        <div className="mt-3 flex flex-wrap gap-2">{categories.map(item => {
          const choice = filters[item.id] ?? "any";
          const label = choice === "any" ? t("lib_any") : copy[choice];
          return <button type="button" className="yomi-button yomi-button-secondary" key={item.id}
            aria-label={item.name + ": " + label}
            onClick={() => setFilters(current => ({ ...current, [item.id]: nextFilterChoice(current[item.id] ?? "any") }))}>
            <bdi>{item.name}</bdi>{choice !== "any" && " · " + label}
          </button>;
        })}</div>
        <p className="mt-2 text-xs">{copy.cycle}</p>
      </details>
      {activeFilters.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-3">
        <ul aria-label={copy.active} className="flex flex-wrap gap-2">{activeFilters.map((item) => <li key={item.id} className="rounded-md border border-white/10 px-2 py-1 text-xs"><strong>{filters[item.id] === "include" ? copy.include : copy.exclude}</strong> <bdi>{item.name}</bdi></li>)}</ul>
        <button type="button" className="yomi-text-link text-xs" onClick={() => { setFilters({}); filterSummary.current?.focus(); }}>{copy.clear}</button>
      </div>}
    </div>}
    <div className="release-layout" data-week={week || undefined}>
    <section className="room-calendar yomi-surface p-4 sm:p-6" aria-label={t("release_calendar")}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl text-slate-100" aria-live="polite">{date.toLocaleDateString(language, { month: "long", year: "numeric", timeZone: "UTC" })}</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="yomi-button yomi-button-secondary"
            onClick={()=>{setWeek(!week);setSelected(null);}}>{week ? copy.month : copy.week}</button>
          <button type="button" className="yomi-icon-button" aria-label={week?copy.prevWeek:copy.prevMonth} onClick={() => goTo(week?cursor-7*86400000:shiftCalendarMonth(cursor, -1))}><ChevronLeft /></button>
          <button type="button" className="yomi-button yomi-button-secondary" onClick={() => {goTo(today);setSelected(today);}}>{t("today")}</button>
          <button type="button" className="yomi-icon-button" aria-label={week?copy.nextWeek:copy.nextMonth} onClick={() => goTo(week?cursor+7*86400000:shiftCalendarMonth(cursor, 1))}><ChevronRight /></button>
        </div>
      </div>
      <p id="calendar-keyboard" className="sr-only">{copy.keys}</p>
      <div ref={grid} className="yomi-calendar-grid" role="group" aria-label={copy.dates} aria-describedby="calendar-keyboard">
        {Array.from({ length: 7 }, (_, index) => <span key={`week-${index}`} className="yomi-calendar-weekday">{dates.weekday.format(Date.UTC(2024, 0, index + 1))}</span>)}
        {days.map((day, index) => day === null ? <span key={`blank-${index}`} /> : <button
          type="button" key={day} data-day={day} tabIndex={day === cursor ? 0 : -1}
          className={`yomi-calendar-day ${day === today ? "is-today" : ""}`} aria-current={day === today ? "date" : undefined}
          aria-pressed={selected === day} aria-label={dates.full.format(day) + (events.has(day) ? ", " + message("day", { count: events.get(day)! }) : "")}
          onFocus={() => setCursor(day)} onClick={() => { setCursor(day); setSelected(selected === day ? null : day); }}
          onKeyDown={(event) => {
            const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
            const mirror = horizontal && getComputedStyle(event.currentTarget).direction === "rtl";
            const destination = calendarKeyboardDay(day, mirror ? (event.key === "ArrowLeft" ? "ArrowRight" : "ArrowLeft") : event.key);
            if (destination === undefined) return;
            event.preventDefault();
            goTo(destination, true);
          }}
        ><span>{new Date(day).getUTCDate().toLocaleString(language)}</span>{events.has(day) && <small>{events.get(day)?.toLocaleString(language)}</small>}</button>)}
      </div>
    </section>
    <section className="release-list" aria-label={copy.estimates}>
    {selected===null ? <h2 className="font-display text-xl">{week?copy.weekly:copy.monthly}</h2> : <div className="flex flex-wrap items-center gap-3 text-sm">
      <strong>{dates.full.format(selected)}</strong>
      <button type="button" className="yomi-text-link" onClick={()=>{setSelected(null);goTo(selected,true);}}>{week ? copy.allWeek : copy.allMonth}</button>
    </div>}
    {estimates.isPending ? <p role="status" className="mt-5 text-sm text-slate-400">{copy.loading}</p>
      : estimates.isError ? <p role="alert" className="mt-5 text-sm">{copy.failure} <button className="yomi-text-link" onClick={() => void estimates.refetch()}>{t("retry")}</button></p>
      : <div className="mt-6">
        <div className="mb-4 text-xs text-slate-400">
          <span ref={result} tabIndex={-1} role="status">{estimates.isFetching ? copy.loading : [
            message("checked", { count: rows.length - failures, total: candidates.length }),
            overdue && message("late", { count: overdue }),
            irregular && message("irregular", { count: irregular }),
            failures && message("failed", { count: failures }),
          ].filter(Boolean).join(" · ")}</span>
          {failures > 0 && <> <button ref={retry} className="yomi-text-link" aria-disabled={estimates.isFetching}
            onBlur={() => { returnFocus.current = false; }}
            onClick={() => {
              if (estimates.isFetching) return;
              returnFocus.current = document.activeElement === retry.current;
              void estimates.refetch({ cancelRefetch: false });
            }}>{t("retry")}</button></>}
        </div>
        {matching.length ? <div className="yomi-surface">{matching.sort((a, b) => a.estimate!.date - b.estimate!.date).map(({ book, estimate }) =>
          <BookLink key={book.id} bookId={book.id} className="yomi-surface-row">
            <div className="yomi-row-copy">
              <span dir="auto" className="yomi-row-title">{book.title}</span>
              <p>{message("date", { date: dates.short.format(estimate!.date) })} · {message("interval", { days: dates.interval.format(estimate!.interval) })}</p>
              <small>{message("sample", { count: estimate!.samples })}</small>
            </div>
            <ChevronRight className="h-4 w-4 text-slate-400" />
          </BookLink>)}</div>
          : !failures && <p className="py-6 text-sm text-slate-400">{selected !== null ? copy.noDay : week ? copy.noWeek : copy.noMonth}</p>}
        {considered.length < candidates.length && <button className="yomi-button yomi-button-secondary mt-4" onClick={() => setLimit(value => value + 24)}>{copy.checkMore}</button>}
      </div>}
    </section>
    </div>
  </>;
}

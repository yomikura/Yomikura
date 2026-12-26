import {SpiritVisit} from "../components/spirit/EmptySpirit";
import { DesktopUpdates, useUpdateOwner } from "../hooks/useDesktopAppUpdate";
import { Link, Navigate, Route, Routes, UNSAFE_LocationContext, useLocation, useNavigationType, useParams, type Location } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useLayoutEffect, useRef, type ReactNode } from "react";
import { FeedbackProvider } from "../components/ui/FeedbackProvider";
import { NavigationScroll } from "./NavigationScroll";
import { BookNavigation } from "./BookNavigation";
import { PrivacyGuard } from "../components/PrivacyGuard";
import { useBlockedStorageUpgrades } from "../api/suwayomi/deviceDatabase";
import { useTranslation } from "../hooks/useTranslation";
import { startRoutes } from "../stores/navigationPreferences";
import { isTauri, useSettingsStore } from "../stores/useSettingsStore";
import { extraReadingCopy, translate, type TranslationKey } from "../locales/translations";

const AppShell = lazy(() => import("../components/layout/AppShell"));
const SettingsPage = lazy(() => import("../pages/SettingsPage"));
const LibraryPage = lazy(() => import("../features/library/LibraryPage"));
const MangaDetailPage = lazy(() => import("../features/manga/MangaDetailPage"));
const ReaderPage = lazy(() => import("../features/reader/ReaderPage"));
const SourcesPage = lazy(() => import("../features/browse/SourcesPage"));
const SourceBrowsePage = lazy(() => import("../features/browse/SourceBrowsePage"));
const SourcePrefsPage = lazy(() => import("../features/browse/SourcePrefsPage"));
const GlobalSearchPage = lazy(() => import("../features/browse/GlobalSearchPage"));
const ExtensionsPage = lazy(() => import("../features/extensions/ExtensionsPage"));
const ReposPage = lazy(() => import("../features/extensions/ReposPage"));
const UpdatesPage = lazy(() => import("../features/updates/UpdatesPage"));
const HistoryPage = lazy(() => import("../features/history/HistoryPage"));
const DownloadsPage = lazy(() => import("../features/downloads/DownloadsPage"));
const InsightsPage = lazy(() => import("../features/insights/InsightsPage"));
const BrowserSetupPage = lazy(() => import("../features/setup/BrowserSetupPage"));
const DesktopLaunch = lazy(() => import("./DesktopLaunch"));
const BrowserExternalOpen = lazy(() => import("./BrowserExternalOpen"));
const SharedTitlePage = lazy(() => import("./SharedTitlePage"));
const NotificationMonitor = lazy(() => import("../notifications/NotificationMonitor"));
const AmbientUnreadUpdates = lazy(() => import("../features/updates/AmbientUnreadUpdates"));
const BookShortcutPage = lazy(() => import("../features/manga/BookShortcutPage"));

const screens = {
  library: LibraryPage, updates: UpdatesPage, history: HistoryPage, downloads: DownloadsPage,
  browse: SourcesPage, "browse/sources": SourcesPage, "browse/search": GlobalSearchPage,
  extensions: ExtensionsPage, "browse/extensions": ExtensionsPage,
  "extensions/repos": ReposPage, "browse/extension-repos": ReposPage,
  settings: SettingsPage, "settings/:section": SettingsPage, setup: BrowserSetupPage,
  statistics: InsightsPage, upcoming: InsightsPage, "open-book": BookShortcutPage,
};

// Device caches and a loopback/LAN engine can remain usable when the browser
// reports offline. Let the actual request and each feature's fallback decide.
const queryClient = new QueryClient({ defaultOptions: { queries: { networkMode: "always" }, mutations: { networkMode: "always" } } });

function MissingPage({ title = "page_not_found" }: { title?: TranslationKey }) {
  const { t } = useTranslation();
  return <section className="yomi-route-empty"><h1>{t(title)}</h1><p>{t("check_reading_link")}</p>
    <Link to="/library" className="yomi-button yomi-button-primary">{t("open_library")}</Link>
  </section>;
}

function ReadingRoute({ parameter, children }: { parameter: "mangaId" | "chapterId"; children: ReactNode }) {
  const id = useParams()[parameter];
  if (id && /^\d+$/.test(id) && Number(id) <= 2147483647) return children;
  return <MissingPage title={parameter === "mangaId" ? "invalid_book_link" : "invalid_chapter_link"} />;
}

function StartScreen() {
  const ready = useSettingsStore(state => state.hasHydrated);
  const start = useSettingsStore(state => state.experience.navigation.start);
  return ready ? <Navigate to={startRoutes[start]} replace /> : null;
}

function launchScreen(settings = false) {
  return <div className={settings ? "yomi-settings-backdrop yomi-launch" : "yomi-launch"}
    role="status" aria-label={settings ? "Loading Settings" : "Loading Yomikura"}>
    <img src="yomikura-logo.png" alt="" />
  </div>;
}

function App() {
  const updates = useUpdateOwner();
  const location = useLocation();
  const navigationType = useNavigationType();
  const backdrop = location.pathname.startsWith("/settings") ? location.state?.settingsBackdrop as Location | undefined : undefined;
  // Direct Settings links have no previous screen. Retain the shell's connection
  // lifecycle without mounting a second Settings tree or loading a library.
  const directSettings = /^\/settings(?:\/[^/]+)?\/?$/i.test(location.pathname) && !backdrop;
  const windowed = !!backdrop || directSettings;
  // Desktop may mount the workspace after the lock check. Capture the
  // trigger when the ref detaches, before a warm Settings panel takes focus.
  const previous = useRef<HTMLElement | null>(null);
  const bindWorkspace = useCallback((node: HTMLDivElement | null) => {
    if (!node) {
      // :focus can be empty in a background WebView. Confirm ownership
      // against the mounted workspace before restoring this element.
      if (!windowed) previous.current = document.activeElement as HTMLElement | null;
      return;
    }
    node.inert = windowed;
    const trigger = previous.current;
    if (!windowed && trigger) {
      previous.current = null;
      queueMicrotask(() => {
        if (node.isConnected && !node.inert && document.activeElement === document.body) {
          (node.contains(trigger) ? trigger : node.querySelector<HTMLElement>("[data-prefs]"))?.focus({ preventScroll: true });
        }
      });
    }
  }, [windowed]);
  const storageWaiting = useBlockedStorageUpgrades((count) => count > 0);
  const { language, t } = useTranslation();
  useLayoutEffect(() => { document.documentElement.lang = language; }, [language]);
  return (
    <DesktopUpdates.Provider value={updates}>
    <QueryClientProvider client={queryClient}>
      <PrivacyGuard><FeedbackProvider><BookNavigation>
      <NavigationScroll />
      <Suspense fallback={null}><AmbientUnreadUpdates /></Suspense>
      <Suspense fallback={null}><NotificationMonitor /></Suspense>
      <Suspense fallback={null}>{isTauri() ? <DesktopLaunch /> : <BrowserExternalOpen />}</Suspense>
      {storageWaiting && <aside className="yomi-content-surface fixed inset-x-4 bottom-24 z-50 mx-auto max-w-lg p-4 text-sm" role="status" aria-label={t("b_waiting")}>
        <strong>{t("b_waiting")}</strong>
        <p>{t("b_tabs")}</p>
      </aside>}
      <div ref={bindWorkspace} className="contents" aria-hidden={windowed || undefined}>
      <Suspense fallback={launchScreen()}>
      <UNSAFE_LocationContext.Provider value={{ location: backdrop ?? location, navigationType }}>
      <SpiritVisit><Routes>
        <Route path="/" element={<StartScreen />} />
        <Route path="/open-store" element={<p role="status" className="yomi-workspace">{t("opening_store_invitation")}</p>} />
        <Route path="/open-title" element={<SharedTitlePage />} />
        <Route element={<AppShell />}>
          {Object.entries(screens).map(([path, Screen]) => <Route key={path} path={path} element={directSettings ? null : <Screen />} />)}
          <Route path="/manga/:mangaId" element={<ReadingRoute parameter="mangaId"><MangaDetailPage /></ReadingRoute>} />
          <Route path="/browse/:sourceId" element={<SourceBrowsePage />} />
          <Route path="/browse/source/:sourceId/settings" element={<SourcePrefsPage />} />
          <Route path="/reader/:chapterId" element={<ReadingRoute parameter="chapterId"><ReaderPage /></ReadingRoute>} />
        </Route>
        <Route path="*" element={<main><MissingPage /></main>} />
      </Routes></SpiritVisit>
      </UNSAFE_LocationContext.Provider>
      </Suspense>
      </div>
      {windowed && <Suspense fallback={launchScreen(true)}>
        <Routes>
          <Route path="/settings/:section?" element={<SettingsPage windowed={!directSettings} />} />
        </Routes>
      </Suspense>}
      </BookNavigation></FeedbackProvider></PrivacyGuard>
    </QueryClientProvider>
    </DesktopUpdates.Provider>
  );
}

export default function Startup({ initialLanguage = "en" }: { initialLanguage?: string }) {
  const issue = useSettingsStore(state => state.settingsReadFailed);
  return issue ? <AccessFailure issue={issue} language={initialLanguage} /> : <App />;
}

function AccessFailure({ issue, language }: { issue: TranslationKey; language: string }) {
  // The normal store is deliberately unhydrated. Use the language pack that
  // was loaded before mount, including the emergency English fallback.
  const copy = extraReadingCopy(language);
  const t = (key: TranslationKey) => translate(language, key, copy);
  return <main lang={language !== "en" && copy !== extraReadingCopy("en") ? language : "en"} className="yomi-launch">
    <section className="yomi-content-surface max-w-md p-6">
      <p role="alert">{t(issue)}</p>
      <button type="button" className="yomi-button yomi-button-primary mt-4" onClick={() => location.reload()}>{t("screen_reload")}</button>
    </section>
  </main>;
}

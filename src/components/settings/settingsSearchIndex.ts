import english from "../../locales/preferences/preferences-en";
import type {PreferenceCopy} from "../../locales/preferences/usePreferenceCopy";
import { canSaveBrowserChapters } from "../../stores/useDownloadStore";
import { validateServerBaseUrl } from "../../config/server";
import { managedProfileId, type useSettingsStore } from "../../stores/useSettingsStore";
import type { ReaderExperience } from "../../stores/readerExperience";
import { translations, type TranslationKey } from "../../locales/translations";

export const SETTINGS_TAB_TRANSLATIONS = {
  appearance: "appearance", reader: "reader", library: "library", browse: "browse", statistics: "statistics", privacy: "privacy",
  offline: "storage", backup: "backups", connection: "connection", advanced: "advanced", about: "about",
} as const;
export type SettingsSection = keyof typeof SETTINGS_TAB_TRANSLATIONS;
export const SETTINGS_TABS = Object.keys(SETTINGS_TAB_TRANSLATIONS) as SettingsSection[];

type Eligibility = { deviceCopies?: boolean; remote: boolean; login: boolean; live: boolean; reader: ReaderExperience };
export function settingEligibility(state: ReturnType<typeof useSettingsStore.getState>, desktop: boolean): Eligibility {
  const url = validateServerBaseUrl(state.serverBaseUrl);
  const remote = !state.mockMode && !!state.activeProfileId && state.activeProfileId !== managedProfileId(state);
  return {deviceCopies: desktop || state.mockMode || canSaveBrowserChapters(), remote, login:remote && url.valid && (!desktop || url.normalizedUrl.startsWith("https://")),
    live: !state.mockMode && state.connectionStatus === "connected", reader:state.experience.reader};
}

type Requirement = "deviceCopies" | "remote" | "login" | "live" | "verticalNavigator" | "eInkFlash" | "widePages" | "wideWebtoon";
type SearchEntry = { preference?: keyof PreferenceCopy; requires?: Requirement; section: SettingsSection; id: string; label: string; keywords?: string; translation?: TranslationKey; desktop?: boolean };
// The search index and the actual controls share one label for each reader preference.
export const readerKeys = [
  "background",
  "rotation",
  "showPageNumber",
  "keepAwake",
  "autoFullscreen",
  "startHidden",
  "showReadingMode",
  "showTapZones",
  "skipRead",
  "skipFiltered",
  "skipDuplicates",
  "pauseBetweenChapters",
  "tapLayout",
  "invertTapZones",
  "hideControlsOnScroll",
  "zoomAnimationMs",
  "swipePages",
  "swipeAcrossChapters",
  "webtoonTapNavigation",
  "doubleTapZoom",
  "disableZoomOut",
  "verticalNavigator",
  "navigatorLeft",
  "widePages",
  "wideWebtoon",
  "zoomStart",
  "reversePagedHalves",
  "reverseStripHalves",
  "autoZoomWide",
  "panWidePages",
  "pageActions",
  "autoWebtoon",
  "reverseWideRotation",
  "eInkFlash",
  "flashEvery",
  "flashDuration",
  "darkFlash",
  "swipeLeft",
  "swipeRight",
] as const satisfies readonly (keyof ReaderExperience & keyof PreferenceCopy)[];
export type ReaderPreference = typeof readerKeys[number];
const depends: Partial<Record<ReaderPreference,Requirement>> = {
  navigatorLeft:"verticalNavigator", reversePagedHalves:"widePages", reverseStripHalves:"wideWebtoon",
  flashEvery:"eInkFlash", flashDuration:"eInkFlash", darkFlash:"eInkFlash",
};

export const settingsControls: SearchEntry[] = [
  { section: "appearance", id: "appearance-spirit", translation:"appearance_spirit", label: "Reading spirit", keywords: "companion mascot" },
  { section: "appearance", id: "appearance-palette", translation:"appearance_palette", label: "Color palette", keywords: "theme ink ember forest sakura moonstone dark light system" },
  { section: "appearance", id: "appearance-cover-atmosphere", label: english.atmosphere, preference: "atmosphere" },
  { section: "appearance", id: "appearance-language", label: "Language", translation: "language", keywords: "locale translation" },
  { section: "appearance", id: "appearance-high-contrast", label: "High contrast mode", translation: "high_contrast" },
  { section: "appearance", id: "appearance-reduce-motion", label: "Reduce motion", keywords: "animation", translation: "reduce_motion" },
  { section: "appearance", id: "appearance-chapter-dates", label: english.dateFormat, preference: "dateFormat" },
  { section: "reader", id: "reader-reading-mode", translation:"reader_mode", label: "Reading mode", keywords: "webtoon long strip vertical rtl ltr direction" },
  { section: "reader", id: "reader-page-scaling", preference:"scaling", label: english.scaling, keywords: "fit size width height original smart" },
  { section: "reader", id: "reader-navigation-zones", preference:"zones", label: english.zones, keywords: "tap click" },
  { section: "reader", id: "reader-shortcut-scope", translation:"keys_scope", label: "Shortcut scope", keywords: "keyboard reader focus" },
  { section: "reader", id: "reader-page-transitions", preference:"transitions", label: english.transitions },
  { section: "reader", id: "reader-download-ahead", preference:"ahead", label: english.ahead },
  { section: "reader", id: "reader-long-strip-gap", translation:"reader_gap", label: "Gap between long-strip pages", keywords: "spacing" },
  { section: "reader", id: "reader-infinite-reading", label: "Infinite chapter reading (webtoon)", preference:"infinite" },
  { section: "reader", id: "reader-auto-delete", label: "Auto-delete read chapters", translation: "auto_delete_read" },
  { section: "library", id: "system-notifications", translation:"notify_title", label: "System notifications", keywords: "alerts permission windows notifications quiet hours" },
  { section: "library", id: "library-automatic-checks", preference:"policyInterval", label: english.policyInterval, keywords: "library automatic update schedule" },
  { section: "privacy", id: "privacy-incognito", translation: "shell_private_read", label: "Incognito reading", keywords: "recording history" },
  { section: "privacy", id: "privacy-downloads-only", translation: "onlyDownloads", label: "Downloaded books only" },
  { section: "privacy", id: "privacy-curtain", preference: "curtain", label: english.curtain, keywords: "privacy curtain" },
  { section: "browse", id: "browse-manage-stores", preference: "manageStores", label: english.manageStores, keywords: "extensions repository publisher" },
  { section: "offline", id: "storage-ahead", preference:"aheadReading", label: english.aheadReading },
  { section: "offline", id: "storage-parallel", preference:"deviceCount", label: english.deviceCount, requires: "deviceCopies" },
  { section: "offline", id: "storage-preload-pages", preference:"preload", label: english.preload, keywords: "prefetch preload" },
  { section: "offline", id: "storage-unmetered-device", preference:"deviceOnly", label: english.deviceOnly, requires: "deviceCopies" },
  { section: "offline", id: "storage-tall-images", preference:"tall", label: english.tall, requires: "deviceCopies" },
  { section: "backup", id: "server-backup-schedule", preference: "serverBackups", label: english.serverBackups, keywords: "server schedule retention", requires: "live" },
  { section: "backup", id: "backup-sections", preference: "backupSections", label: english.backupSections, keywords: "custom manual export", requires: "live" },
  { section: "backup", id: "device-recovery-title", preference: "deviceRecovery", label: english.deviceRecovery, keywords: "portable preferences chapters notes" },
  { section: "backup", id: "backup-schedule", preference: "backupSchedule", label: english.backupSchedule, keywords: "automatic backups" },
  { section: "connection", id: "connection-test", label: "Test Connection", translation: "test_connection", keywords: "verify reachability server address" },
  { section: "appearance", id: "nav-start", label: "Start screen", keywords: "startup launch home history", translation: "nav_start" },
  { section: "appearance", id: "nav-slot-0", label: "Compact navigation", keywords: "tabs bottom destinations reorder mobile history", translation: "nav_compact" },
  { section: "appearance", id: "nav-labels", label: "Always show labels", keywords: "navigation selected icons", translation: "nav_labels" },
  { section: "appearance", id: "nav-right", label: "Sidebar on the right", keywords: "navigation side left rail", translation: "nav_right" },
  { section: "appearance", id: "nav-quick", label: "Show Quick Open in the sidebar", keywords: "search navigation Alt K", translation: "nav_quick" },
  { section: "appearance", id: "appearance-black", label: "Pure black in dark mode", keywords: "oled amoled", translation: "appearance_black" },
  { section: "appearance", id: "appearance-density", label: "Library cover density", keywords: "compact spacious", translation: "appearance_density" },
  { section: "reader", id: "reader-crop-borders", preference:"crop", label: english.crop, keywords: "trim margins" },
  { section: "browse", id: "browse-concurrency", preference: "concurrency", label: english.concurrency, keywords: "parallel search concurrency" },
  { section: "browse", id: "browse-mature", preference: "matureSources", label: english.matureSources, keywords: "content mature nsfw adult" },
  { section: "browse", id: "browse-installed-filter", preference: "filterInstalled", label: english.filterInstalled, keywords: "installed mature nsfw" },
  { section: "browse", id: "browse-hide-library", preference: "hideAdded", label: english.hideAdded, keywords: "discover" },
  { section: "library", id: "collection-rules-title", preference: "collectionRules", label: english.collectionRules, keywords: "category default automatic downloads" },
  { section: "library", id: "library-duplicates", preference:"duplicateEditions", label: english.duplicateEditions, keywords: "scanlator" },
  { section: "advanced", id: "developer-title", label: "Developer and recovery tools", keywords: "reset setup onboarding settings demo" },
  { section: "reader", id: "reader-concurrent-downloads", preference:"parallel", label: english.parallel, keywords: "parallel queue", requires: "deviceCopies" },
  { section: "advanced", id: "advanced-sync", label: "SyncYomi and KOReader", keywords: "external sync server" },
  { section: "advanced", id: "advanced-opds", label: "OPDS feed", keywords: "catalog", translation: "opds_feed" },
  { section: "advanced", id: "advanced-trackers", label: "Tracker accounts", keywords: "sign in", translation: "tracker_settings" },
  { section: "advanced", id: "advanced-health", label: "Extension health", keywords: "source diagnostics", translation: "extension_health" },
  { section: "advanced", id: "maintenance-title", label: "Maintenance", keywords: "migration duplicates" },
  { section: "about", id: "support-preview", label: "Preview support report", translation: "preview_support", keywords: "troubleshooting diagnostic versions" },
  { section: "connection", id: "library-login-summary", label: "Sign in to a protected library", keywords: "UI login authentication password Basic Simple", requires: "login" },
  { section: "connection", id: "connection-timeout", preference: "connectionTimeout", label: english.connectionTimeout, keywords: "seconds network address", requires: "remote" },
  { section: "connection", id: "connection-retry", preference: "connectionRetry", label: english.connectionRetry, keywords: "network", requires: "remote" },
  { section: "privacy", id: "tracking-auto", preference: "trackingAuto", label: english.trackingAuto, keywords: "automatic tracking" },
  { section: "privacy", id: "tracking-manual", preference: "trackingManual", label: english.trackingManual, keywords: "manual tracking", requires: "live" },
  { section: "privacy", id: "desktop-window-title", preference: "desktopTitle", label: english.desktopTitle, keywords: "hello screen captures lock tray quit", desktop: true },
  ...readerKeys.map((key):SearchEntry => ({
    section:"reader",id:"read-"+key,label:english[key],preference:key,desktop:key==="autoFullscreen",
    requires:depends[key],
  })),
];

const descriptions: Record<SettingsSection, string> = {
  appearance: "theme accent cover color dark light",
  reader: "reader layout zoom shortcuts keyboard filters rotate crop presets",
  library: "library updates metadata collections category unread",
  statistics: "stats reading time activity progress counts chapters genres",
  privacy: "incognito history hide library tracks privacy",
  browse: "browse discover sources nsfw mature extensions",
  offline: "disk storage cache downloads cleanup saved",
  backup: "backup restore data recovery",
  connection: "suwayomi server profiles URL CORS connection",
  advanced: "local comic import CBZ CBR OPDS tracker maintenance portable diagnostics",
  about: "version license help GitHub support",
};
const sectionResults: Partial<Record<SettingsSection, string>> = {
  privacy: "Reading and privacy", offline: "Offline storage", backup: "Backup and restore",
  connection: "Server profiles", advanced: "Advanced tools", about: "About Yomikura",
};

export const settingsSearchCopy: Record<string, readonly [label: string, results: string, empty: string]> = {
  en: ["Search settings", "Settings search results", "No matching setting."],
  es: ["Buscar ajustes", "Resultados de búsqueda de ajustes", "No hay ajustes que coincidan."],
  fr: ["Rechercher dans les paramètres", "Résultats de recherche", "Aucun paramètre correspondant."],
  de: ["Einstellungen durchsuchen", "Suchergebnisse", "Keine passende Einstellung."],
  ja: ["設定を検索", "設定の検索結果", "一致する設定がありません。"],
  pt: ["Pesquisar configurações", "Resultados da pesquisa", "Nenhuma configuração encontrada."],
  zh: ["搜索设置", "设置搜索结果", "没有匹配的设置。"],
  ru: ["Поиск настроек", "Результаты поиска", "Подходящие настройки не найдены."],
  it: ["Cerca impostazioni", "Risultati della ricerca", "Nessuna impostazione corrispondente."],
  ko: ["설정 검색", "설정 검색 결과", "일치하는 설정이 없습니다."],
};

const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export type SettingResult = { section: SettingsSection; label: string; id?: string };

export function findSettings(query: string, translate: (key: TranslationKey) => string, desktop: boolean, scope?: Eligibility, copy?: PreferenceCopy): SettingResult[] {
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const matches = (text: string) => {
    const value = normalize(text);
    return words.every((word) => value.includes(word));
  };
  const controls = settingsControls.filter(({desktop:native,requires}) => {
    if (native && !desktop) return false;
    if (!requires) return true;
    if (requires === "deviceCopies") return desktop || !!scope?.deviceCopies;
    if (!scope) return false;
    if (requires === "widePages" || requires === "wideWebtoon") return scope.reader[requires] === "split";
    if (requires === "verticalNavigator" || requires === "eInkFlash") return scope.reader[requires];
    return scope[requires];
  }).flatMap((entry) => {
    const label = (entry.preference && copy?.[entry.preference]) ||
      (entry.translation && translate(entry.translation)) || entry.label;
    return matches(label + " " + entry.label + " " + (entry.keywords ?? "")) ? [{ id: entry.id, label, section: entry.section }] : [];
  });
  const sections = SETTINGS_TABS.flatMap((section) => {
    const key = SETTINGS_TAB_TRANSLATIONS[section];
    const localized = translate(key), english = translations.en[key];
    const label = localized === english ? sectionResults[section] ?? english : localized;
    return matches(label + " " + english + " " + (sectionResults[section] ?? "")) || !controls.length && matches(descriptions[section]) ? [{ section, label }] : [];
  });
  return [...sections, ...controls];
}

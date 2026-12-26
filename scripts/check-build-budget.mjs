import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve("dist");
const readerPageAllowance = 80 * 1024;
const settingsPageAllowance = 134 * 1024;
const repairStorageAllowance = 4 * 1024;
const historyAndDownloadsAllowance = 23 * 1024;
const updatesRouteAllowance = 12 * 1024;
const startupLifecycleAllowance = 3 * 1024;
const libraryRoutesAllowance = 88 * 1024;
// Move another 17 KiB of existing catalog code to the bounded Discover routes.
// Transfer 5.5 KiB of the former 5950-byte source settings chunk to
// Discover. The shell also indexes the separate settings and catalog chunks.
const searchRoutesAllowance = (39 + 5.5) * 1024;
const extensionRoutesAllowance = 27 * 1024;
// Writes must check the address-change journal even before Connection settings opens.
const remoteLibraryJournalAllowance = 3 * 1024;
// Keep the full-height onboarding and day/night Incognito artwork available offline.
const themedArtworkAllowance = 1792 * 1024;
const onboardingAndIncognitoAllowance = 8 * 1024;
// Allow three optimized 360 x 540 palette cover fallbacks in the offline shell.
const fallbackCoverAllowance = 48 * 1024;
// Shared provider ownership, progress reconciliation and cross-window review guards.
const trackingAllowance = 8 * 1024;
// Connection checks and profile ownership are shared. Login forms and renewal stay lazy.
const connectionAllowance = 3 * 1024;
// Startup routing, localized destinations, compact tabs and rail placement.
// Shared release status, native update ownership and PWA generation isolation.
const shellAllowance = 8 * 1024;
// Shared restore guards and protected backup transport. The schedule editor stays under Settings.
const backupAllowance = 7 * 1024;
// Web feedback, cross-route motion and responsive surfaces. Keep the JS
// increment separate so unused stylesheet space cannot pay for scripts.
const webMotionBytes = 3 * 1024;
// Section navigation, calendar agenda and paired controls for wide settings panes.
const webStylesBytes = 29 * 1024;
// Recovery fencing is shared with the offline queue. Navigation motion is CSS.
// The Activity dialog and shared transfer indicator have their own on-demand cap.
const checkpointBytes = 4 * 1024;
const navigationStyles = 6 * 1024;
const activityTriggerBytes = 1536;
// Shared offer state, reminder handling and native/PWA entry controls.
// The illustrated dialog and edition styles are measured separately.
const releaseShellBytes = 2 * 1024;
const switchStylesBytes = 2 * 1024;
// System event producers and the service worker are shared. Settings and
// delivery logic are measured separately below.
const notificationHooks = 3 * 1024;
const notificationWorker = 1536;
// Shared page-turn, cancellable panel opening and status/skeleton styles.
const waitJs = 2560;
// Entry snapshots, profile isolation, scoped library preferences and history handoff.
const browseEntry = 6 * 1024 + 512;
const labelEntry = 1024; // Library command, navigation guards and reader label entry points
const spiritEntry = 1024; // visit lifetime and deferred illustration loader
const reportEntry = 1024; // edition lookup document, shared refresh helper and lazy imports
const smartEntry = 512; // lazy editor import and stylesheet index
const waitCss = 5 * 1024;
// The settings read barrier and its offline recovery control must work even
// if optional routes and language packs cannot load. This is one shared cost.
const settingsRecoveryBytes = 896;
const limits = {
  // Original palette-aware branding and self-hosted display type ship offline.
  // Preserve beta.5's measured application allowance, plus bounded legal text.
  // Keep the workspace chrome and offline fallback cover within a bounded allowance.
  // Includes reader preferences, durable queue ownership, and guarded cleanup.
  totalBytes: labelEntry + spiritEntry + browseEntry + reportEntry + smartEntry + waitJs + waitCss + releaseShellBytes + switchStylesBytes + notificationWorker + notificationHooks + activityTriggerBytes + checkpointBytes + navigationStyles + webMotionBytes + webStylesBytes + 3 * 1024 * 1024 + 95 * 1024 + trackingAllowance + connectionAllowance + shellAllowance + backupAllowance + 22 * 1024 - readerPageAllowance - settingsPageAllowance + repairStorageAllowance - historyAndDownloadsAllowance + startupLifecycleAllowance - libraryRoutesAllowance - searchRoutesAllowance - extensionRoutesAllowance + remoteLibraryJournalAllowance + themedArtworkAllowance + onboardingAndIncognitoAllowance + fallbackCoverAllowance - updatesRouteAllowance,
  licenseNoticeBytes: 128 * 1024,
  identityBytes: 768 * 1024 + themedArtworkAllowance,
  // Allow the shared cover lookup, stable Local chapter IDs and runtime diagnostics.
  // Allow 1 KiB each for shared contextual navigation and progress storage.
  // Includes reader preferences, shortcuts and storage checks shared by offline routes.
  javascriptBytes: settingsRecoveryBytes + labelEntry + spiritEntry + browseEntry + reportEntry + smartEntry + waitJs + releaseShellBytes + notificationHooks + activityTriggerBytes + checkpointBytes + webMotionBytes + 1024 * 1024 + 97 * 1024 + trackingAllowance + connectionAllowance + shellAllowance + backupAllowance - readerPageAllowance - settingsPageAllowance + repairStorageAllowance - historyAndDownloadsAllowance + startupLifecycleAllowance - libraryRoutesAllowance - searchRoutesAllowance - extensionRoutesAllowance + remoteLibraryJournalAllowance + onboardingAndIncognitoAllowance - updatesRouteAllowance,
  // Includes timed reading, gesture handling and the lazy spread export. The picker shares the controls allowance.
  // Return markers, bookmarks and verified transfer feedback.
  // Session-only chapter-picker return, including owner and page checks.
  readerPageBytes: 130 * 1024, // includes handoff and prefetch guards for the lazy chapter window
  readerChromeBytes: 21 * 1024, // picker filters, bookmark labels and keyboard controls
  tooltipBytes: 4 * 1024,
  // Shared Settings navigation and the lazy personalization panel, including palette illustrations.
  settingsPageBytes: 157 * 1024, // Storage and earlier libraries load on demand.
  // Includes the source queue and saved chapter manager. Shared storage UI stays under Settings.
  // Includes the per-library checkpoint duration and storage controls.
  historyAndDownloadsBytes: 55 * 1024, // Includes shared History and Updates labels and their loader.
  downloadsVisualBytes: 53 * 1024,
  // Includes the shared continuation policy and 6 KiB for Library facets, query parsing and bulk presets, plus 1 KiB for removable filter summaries.
  libraryRoutesBytes: 141.25 * 1024, // Includes selection focus across grid/list changes.
  bookDetailsCssBytes: 20 * 1024,
  bookOrganizationBytes: 10 * 1024, // membership reads before and after edits
  trackerPanelBytes: 16 * 1024,
  startupAttemptsBytes: 3 * 1024,
  portableStorageBytes: 4 * 1024,
  conditionalProgressBytes: 2 * 1024,
  // Localized progress comparison and focus recovery. Keep the shared dialog capacity check below.
  deviceRecoveryBytes: 35 * 1024,
  restoreToolsBytes: 8 * 1024,
  pageArchiveBytes: 3.75 * 1024, // Transfer 1.25 KiB of spare capacity to Library.
  coverActionsBytes: 9 * 1024,
  libraryIdentityBytes: 7.5 * 1024, // Includes the English identity and address review fallback.
  remoteRelinkBytes: 6 * 1024,
  supportReportBytes: 5 * 1024,
  notesToolsBytes: 10.5 * 1024, // Localized draft, conflict and unconfirmed sync states.
  // Includes review, duplicate evidence, verified progress and recovery chunks.
  migrationToolsBytes: 56 * 1024, // includes the scanner moved out of Settings and shared English review and recovery text
  extensionRoutesBytes: 39.5 * 1024, // lazy English store guidance and publisher confirmations
  readerChapterActionsBytes: 4 * 1024,
  readerImagePreviewBytes: 3 * 1024,
  readerImageFiltersBytes: 3 * 1024,
  updatesRouteBytes: 36 * 1024,
  // Statistics charts use the existing library response and artwork. Keep the
  // lazy stylesheet bounded separately from route JS and the startup shell.
  // Includes the English fallback and keyboard handling for localized dates.
  insightsPageBytes: 23 * 1024,
  insightsCssBytes: 6 * 1024,
  localImportBytes: 16 * 1024,
  chapterNoticeBytes: 10 * 1024,
  readerWakeBytes: 2 * 1024,
  desktopLaunchBytes: 3 * 1024,
  // First run, the first shelf and the browser guide share the 40 KiB setup allowance.
  setupBytes: 40 * 1024,
  bookShortcutBytes: 8 * 1024,
  trackerLoginBytes: 12 * 1024,
  // Release, Activity, transfers, offline availability, reading year, wait states, smart shelves, reader controls, check reports, Reading desk and keyboard help use 183 additional
  // messages. Only the selected language is loaded.
  readingTranslationPerLanguageBytes: 110.75 * 1024, // selected language including guarded server error messages
  setupGuideTranslationBytes: 15 * 1024,
  externalOpenAndBadgingBytes: 16 * 1024,
  // Cross-window history visibility invalidation (including storage fallback).
  largestJavaScriptBytes: settingsRecoveryBytes + spiritEntry + browseEntry + 256 + 369 * 1024 + checkpointBytes + releaseShellBytes,
};

async function collect(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collect(fullPath));
    else files.push(fullPath);
  }
  return files;
}

try {
  const files = await collect(root);
  const sizes = await Promise.all(files.map(async (file) => ({
    file,
    bytes: (await stat(file)).size,
  })));
  const totalBytes = sizes.reduce((sum, item) => sum + item.bytes, 0);
  const licenseNoticeBytes = sizes.filter((item) => path.relative(root, item.file).replaceAll("\\", "/") === "licenses/THIRD_PARTY_NPM.txt").reduce((sum, item) => sum + item.bytes, 0);
  const identityBytes = sizes.filter((item) => item.file.includes(`${path.sep}identity${path.sep}`)).reduce((sum, item) => sum + item.bytes, 0);
  const javascript = sizes.filter((item) => item.file.endsWith(".js"));
  const javascriptBytes = javascript.reduce((sum, item) => sum + item.bytes, 0);
  const deviceRecoveryBytes = javascript.filter(({ file }) => /^DeviceRecoveryPanel-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const restoreStyles = sizes.find(({file}) => /^RestoreBackupDialog-[\w-]+\.css$/.test(path.basename(file)))?.bytes ?? 0;
  const restoreToolsBytes = javascript.filter(({ file }) => /^(RestoreBackupDialog|backupUpload)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const pageArchiveBytes = javascript.filter(({ file }) => /^pageArchive-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const coverActionsBytes = javascript.filter(({ file }) => /^CoverActions-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const libraryIdentityBytes = javascript.filter(({ file }) => /^LibraryIdentityPanel-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const remoteRelinkBytes = javascript.filter(({ file }) => /^RemoteLibraryRelink-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const supportReportBytes = javascript.filter(({ file }) => /^SupportReport-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const notesToolsBytes = javascript.filter(({ file }) => /^(NotesEditor|bookNoteSync)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const migrationToolsBytes = javascript.filter(({ file }) => /^(BatchMigrationPanel|SourceMigrationDialog|useMigrationCopy|useEditionCopy|DuplicateScanner|migrationProgress|migrationExtras|migrationJournal|migrationSearch|MigrationRecovery)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const extensionRoutesBytes = javascript.filter(({ file }) => /^(ExtensionsPage|ReposPage)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readerChapterActionsBytes = javascript.filter(({ file }) => /^ReaderChapterActions-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readerImageFiltersBytes = javascript.filter(({ file }) => /^ReaderImageFilters-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readerImagePreviewBytes = javascript.filter(({ file }) => /^ReaderImagePreview-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const insightsPageBytes = javascript.filter(({ file }) => /^(InsightsPage|libraryInsights)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readerPageBytes = javascript.filter(({ file }) => /^(ReaderPage|ReaderSync|HorizontalStrip|spreadExport)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readerPickerBytes = javascript.filter(({ file }) => /^ReaderChapterPicker-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readerChromeBytes = sizes.filter(({ file }) => /^ReaderPage-[\w-]+\.css$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const earlierViews = javascript.filter(({file}) => /^(EarlierLibraryData|OfflineSettingsPanel|useArchiveCopy)-[\w-]+\.js$/.test(path.basename(file)));
  const earlierBytes = earlierViews.reduce((sum,item) => sum + item.bytes,0);
  if (earlierViews.length !== 3 || earlierBytes > 15 * 1024) failures.push("Expected three lazy storage modules within 15 KiB together.");
  console.log("Storage and earlier libraries:", earlierBytes, "bytes");
  const settingsPageBytes = javascript.filter(({ file }) => /^(SettingsPage|AboutSettingsPanel|useAboutCopy|PaletteLandscape|DesktopSignIn|ProfileCopy|hostedLogin|ExternalSyncPanel|StorageLocations|settingsSearchIndex)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const historyAndDownloadsBytes = javascript.filter(({ file }) => /^(HistoryPage|DownloadsPage|DownloadPresets|useJournalCopy)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const libraryRoutesBytes = javascript.filter(({ file }) => /^(LibraryPage|MangaDetailPage|bookActions|LibraryControls|useCoverAccent|libraryFacets)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const bookDetailsCssBytes = sizes.filter(({ file }) => /^MangaDetailPage-[\w-]+\.css$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const bookOrganizationBytes = javascript.filter(({ file }) => /^(MangaCategoryModal|BookTags|BookDetailDialog)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const trackerPanelBytes = javascript.filter(({ file }) => /^Tracker(?:Copy|Panel)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const startupAttemptsBytes = javascript.filter(({ file }) => /^StartupAttempts-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const portableStorageBytes = javascript.filter(({ file }) => /^PortableStoragePanel-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const conditionalProgressBytes = javascript.filter(({ file }) => /^progressGuard-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const localImportBytes = javascript.filter(({ file }) => /^LocalImportSection-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const chapterNoticeBytes = javascript.filter(({ file }) => /^(NewChapterNotice|ChapterNoticeSettings)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readerWakeBytes = javascript.filter(({ file }) => /^readerWake-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const desktopLaunchBytes = javascript.filter(({ file }) => /^DesktopLaunch-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const shelfBytes = javascript.filter(({ file }) => /^FirstShelf-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const roomBytes = javascript.filter(({ file }) => /^ReadingRoom-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const browserSetupPageBytes = javascript.filter(({ file }) => /^BrowserSetupPage-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const bookShortcutBytes = javascript.filter(({ file }) => /^(BookShortcutAction|BookShortcutPage|bookShortcuts)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const readingTranslations = javascript.filter(({ file }) => /^reading-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const trackerLoginBytes = javascript.filter(({ file }) => /^(TrackerAccountSignIn-[\w-]+|tracker-return)\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const failures = [];
  const essentials = javascript.filter(({ file }) => /^readingEssentials-[\w-]+\.js$/.test(path.basename(file)));
  const english = readingTranslations.find(({ file }) => path.basename(file).startsWith("reading-en-"));
  const essentialBytes = essentials.reduce((sum, item) => sum + item.bytes, 0);
  if (essentials.length !== 1 || !english || english.bytes + essentialBytes > limits.readingTranslationPerLanguageBytes) {
    failures.push("Count English and its shared essential labels together within the language budget.");
  }
  console.log("Essential English labels:", essentialBytes, "bytes");
  const readingTranslationsBytes = essentialBytes + readingTranslations.reduce((sum, item) => sum + item.bytes, 0);
  // Additional dictionaries load only for the selected non-English locale.
  const discoverControls = javascript.filter(({ file }) => /^Discover(?:Controls|Copy)-[\w-]+\.js$/.test(path.basename(file)));
  const discoverBytes = discoverControls.reduce((sum, item) => sum + item.bytes, 0);
  if (discoverControls.length !== 2 || new Set(discoverControls.map(({file}) => path.basename(file).split("-")[0])).size !== 2 || discoverBytes > 8.5 * 1024) failures.push("Expected lazy Discover labels and catalog controls within 8.5 KiB combined.");
  console.log("Discover controls and labels:", discoverBytes, "bytes");
  // Limit backup screens independently of other Settings routes and preserve startup caps.
  const backupViews = javascript.filter(({ file }) => /^(BackupSettingsPanel|useBackupCopy|BackupSchedulePanel)-[\w-]+\.js$/.test(path.basename(file)));
  const backupViewBytes = backupViews.reduce((sum,item) => sum + item.bytes, 0);
  if (!backupViews.some(({ file }) => path.basename(file).startsWith("BackupSettingsPanel-")) || backupViewBytes > 29 * 1024) failures.push("Expected separate Backups view and schedule within 29 KiB.");
  console.log("Backup controls and schedule:", backupViewBytes, "bytes");
  const profilesPacks = javascript.filter(({ file }) => /^profiles-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestProfiles = Math.max(...profilesPacks.map(item => item.bytes));
  if (profilesPacks.length !== 9 || largestProfiles > 4 * 1024) failures.push("Expected nine lazy profile translations within 4 KiB each.");
  console.log("Largest profiles translation:", largestProfiles, "bytes");
  const archivePacks = javascript.filter(({ file }) => /^archive-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestArchive = Math.max(...archivePacks.map(item => item.bytes));
  if (archivePacks.length !== 9 || largestArchive > 5 * 1024) failures.push("Expected nine lazy archive translations within 5 KiB each.");
  console.log("Largest archive translation:", largestArchive, "bytes");
  const notesPacks = javascript.filter(({ file }) => /^notes-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestNote = Math.max(...notesPacks.map(item => item.bytes));
  if (notesPacks.length !== 9 || largestNote > 2.5 * 1024) failures.push("Expected nine lazy note translations within 2.5 KiB each.");
  console.log("Largest note translation:", largestNote, "bytes");
  const aboutPacks = javascript.filter(({ file }) => /^about-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const aboutLoader = javascript.find(({ file }) => /^useAboutCopy-[\w-]+\.js$/.test(path.basename(file)));
  if (!aboutLoader || aboutLoader.bytes > 4 * 1024) failures.push("Expected the lazy About dictionary and loader within 4 KiB.");
  const largestAbout = Math.max(...aboutPacks.map(item => item.bytes));
  if (aboutPacks.length !== 9 || largestAbout > 4.25 * 1024) failures.push("Expected nine lazy About translations within 4.25 KiB each.");
  console.log("Largest About translation:", largestAbout, "bytes");
  const storesPacks = javascript.filter(({ file }) => /^stores-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestStores = Math.max(...storesPacks.map(item => item.bytes));
  if (storesPacks.length !== 9 || largestStores > 3.75 * 1024) failures.push("Expected nine lazy stores translations within 3.75 KiB each.");
  console.log("Largest stores translation:", largestStores, "bytes");
  const journalPacks = javascript.filter(({ file }) => /^journal-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestJournal = Math.max(...journalPacks.map(item => item.bytes));
  if (journalPacks.length !== 9 || largestJournal > 4.5 * 1024) failures.push("Expected nine lazy journal translations within 4.5 KiB each.");
  console.log("Largest journal translation:", largestJournal, "bytes");
  const policyPacks = javascript.filter(({ file }) => /^policy-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestPolicy = Math.max(...policyPacks.map(item => item.bytes));
  if (policyPacks.length !== 9 || largestPolicy > 3.5 * 1024) failures.push("Expected nine lazy policy translations within 3.5 KiB each.");
  console.log("Largest policy translation:", largestPolicy, "bytes");
  const duplicateTools = javascript.filter(({file}) => /^duplicateRead-[\w-]+\.js$/.test(path.basename(file)));
  if (duplicateTools.length !== 1 || duplicateTools[0].bytes > 4 * 1024) failures.push("Expected one lazy duplicate reader within 4 KiB.");
  console.log("Duplicate reads:", duplicateTools[0]?.bytes, "bytes");
  const policyPanel = javascript.filter(({file}) => /^LibrarySettingsPanel-[\w-]+\.js$/.test(path.basename(file)));
  const panelBytes = policyPanel.reduce((sum, item) => sum + item.bytes, 0);
  if (policyPanel.length !== 1 || panelBytes > 10.5 * 1024) failures.push("Expected one lazy Library preferences panel within 10.5 KiB.");
  console.log("Library preferences:", panelBytes, "bytes");
  const recoveryPacks = javascript.filter(({ file }) => /^recovery-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestRecovery = Math.max(...recoveryPacks.map(item => item.bytes));
  if (recoveryPacks.length !== 9 || largestRecovery > 5 * 1024) failures.push("Expected nine lazy recovery translations within 5 KiB each.");
  console.log("Largest recovery translation:", largestRecovery, "bytes");
  const mirror = javascript.filter(({file}) => /^settingsMirror-[\w-]+\.js$/.test(path.basename(file)));
  if (mirror.length !== 1 || mirror[0].bytes > 1536) failures.push("Expected separate Desktop mirror operations within 1.5 KiB.");
  console.log("Desktop settings mirror:", mirror[0]?.bytes);
  const identityLanguages = javascript.filter(({file}) => /^identity-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  if (identityLanguages.length !== 9 || identityLanguages.some(item => item.bytes > 4.5 * 1024)) failures.push("Expected nine optional library identity language files within 4.5 KiB each.");
  console.log("Largest library identity language:", Math.max(...identityLanguages.map(item => item.bytes)));
  const deviceLanguages = javascript.filter(({file}) => /^device-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const deviceLoader = javascript.filter(({file}) => /^useDeviceCopy-[\w-]+\.js$/.test(path.basename(file)));
  if (deviceLanguages.length !== 9 || deviceLanguages.some(item => item.bytes > 4 * 1024)) failures.push("Expected nine optional desktop language files within 4 KiB each.");
  const deviceLoaderBytes = deviceLoader.reduce((n,item)=>n+item.bytes,0);
  if (deviceLoader.length !== 1 || deviceLoaderBytes > 4 * 1024) failures.push("Expected a separate desktop language loader within 4 KiB.");
  console.log("Desktop maintenance labels:",deviceLoaderBytes,"bytes, largest language",Math.max(...deviceLanguages.map(item=>item.bytes)));
  const backupPacks = javascript.filter(({ file }) => /^backup-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestBackup = Math.max(...backupPacks.map(item => item.bytes));
  if (backupPacks.length !== 9 || largestBackup > 9 * 1024) failures.push("Expected nine lazy backup translations within 9 KiB each.");
  console.log("Largest backup translation:", largestBackup, "bytes");
  const syncCopy = javascript.filter(({file}) => /^ManualSyncCopy-[\w-]+\.js$/.test(path.basename(file)));
  const importLocales = javascript.filter(({file}) => /^imports-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  if (importLocales.length !== 9 || importLocales.some(item => item.bytes > 3 * 1024))
    failures.push("Expected nine optional local import translations within 3 KiB each.");
  console.log("Largest local import translation:", Math.max(...importLocales.map(item => item.bytes)));
  const trackerLocales = javascript.filter(({file}) => /^tracker-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  if (trackerLocales.length !== 9 || trackerLocales.some(item => item.bytes > 4 * 1024))
    failures.push("Expected nine optional book tracking translations within 4 KiB each.");
  console.log("Largest book tracking translation:", Math.max(...trackerLocales.map(item => item.bytes)));
  const syncLocales = javascript.filter(({file}) => /^sync-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  if (syncCopy.length !== 1 || syncCopy[0].bytes > 5 * 1024 || syncLocales.length !== 9 || syncLocales.some(item => item.bytes > 6 * 1024))
    failures.push("Expected the manual sync controls copy within 5 KiB and nine optional translations within 6 KiB each.");
  console.log("Manual sync copy:", syncCopy[0]?.bytes, "largest translation:", Math.max(...syncLocales.map(item=>item.bytes)));
  const collections = javascript.filter(({ file }) => /^collections-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestCollections = Math.max(...collections.map(item => item.bytes));
  if (collections.length !== 9 || largestCollections > 7 * 1024) failures.push("Expected nine lazy collection translations within 7 KiB each.");
  console.log("Largest collection translation:", largestCollections, "bytes");
  const editionsPacks = javascript.filter(({ file }) => /^editions-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestEditions = Math.max(...editionsPacks.map(item => item.bytes));
  if (editionsPacks.length !== 9 || largestEditions > 5.5 * 1024) failures.push("Expected nine lazy edition translations within 5.5 KiB each.");
  console.log("Largest edition translation:", largestEditions, "bytes");
  const migration = javascript.filter(({ file }) => /^migration-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestMigration = Math.max(...migration.map(item => item.bytes));
  if (migration.length !== 9 || largestMigration > 10 * 1024) failures.push("Expected nine lazy migration translations within 10 KiB each.");
  console.log("Largest migration translation:", largestMigration, "bytes");
  const extensions = javascript.filter(({ file }) => /^extensions-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestExtensionPack = Math.max(...extensions.map(item => item.bytes));
  if (extensions.length !== 9 || largestExtensionPack > 4 * 1024) failures.push("Expected nine lazy extension translations within 4 KiB each.");
  console.log("Largest extension translation:", largestExtensionPack, "bytes");
  const privacy = javascript.filter(({ file }) => /^privacy-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestPrivacy = Math.max(...privacy.map(item => item.bytes));
  if (privacy.length !== 9 || largestPrivacy > 5 * 1024) failures.push("Expected nine lazy Privacy translations within 5 KiB each.");
  console.log("Largest Privacy translation:", largestPrivacy, "bytes");
  const discover = javascript.filter(({ file }) => /^discover-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestDiscover = Math.max(...discover.map(item => item.bytes));
  if (discover.length !== 9 || largestDiscover > 8 * 1024) failures.push("Expected nine lazy Discover translations within 8 KiB each.");
  console.log("Largest Discover translation:", largestDiscover, "bytes");
  const insights = javascript.filter(({ file }) => /^insights-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestInsights = Math.max(...insights.map(item => item.bytes));
  if (insights.length !== 9 || largestInsights > 6 * 1024) failures.push("Expected nine lazy Insights translations within 6 KiB each.");
  console.log('Largest Insights translation:', largestInsights, 'bytes');
  const preferences = javascript.filter(({file})=>/^preferences-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const largestPreference = Math.max(...preferences.map(item=>item.bytes));
  if(preferences.length!==9 || largestPreference>19.75*1024) failures.push("Expected nine lazy settings translations within 19.75 KiB each.");
  console.log("Largest settings translation:",largestPreference,"bytes");
  const setupGuideTranslations = javascript.filter(({ file }) => /^guide-[a-z]{2}-[\w-]+\.js$/.test(path.basename(file)));
  const setupGuideBytes = setupGuideTranslations.reduce((sum, item) => sum + item.bytes, 0);
  const externalOpenAndBadgingBytes = javascript.filter(({ file }) => /^(AmbientUnreadUpdates|BrowserExternalOpen|externalOpen)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const updatesJsBytes = javascript.filter(({ file }) => /^(UpdatesPage|updateScope)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const updatesCssBytes = sizes.filter(({ file }) => /^UpdatesPage-[\w-]+\.css$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  // Both dialogs load on demand. Shared search code stays in its original route budget.
  const commandBytes = javascript.filter(({file}) => /^(QuickOpen|ReaderShortcutHelp|readerKeyLabels)-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const commandCss = sizes.filter(({file}) => /^(QuickOpen|ReaderShortcutHelp)-[\w-]+\.css$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const searchRoutes = javascript.filter(({file}) => /^(GlobalSearchPage|SourcesPage|SourceBrowsePage|SourcePrefsPage|SourceVisibility|CatalogReview)-[\w-]+\.js$/.test(path.basename(file)));
  const searchBytes = searchRoutes.reduce((sum, item) => sum + item.bytes, 0);
  // Reviewed copy removal and book suggestions are loaded independently of the shell.
  const chapterTools = javascript.filter(({file}) => /^(BookExtras|ManageCopies|RemoveCopies|manualRemoval)-[\w-]+\.js$/.test(path.basename(file)));
  const chapterBytes = chapterTools.reduce((sum, item) => sum + item.bytes, 0);
  const lazyToolsBytes = [...mirror, ...identityLanguages, ...deviceLoader, ...deviceLanguages, ...importLocales, ...trackerLocales, ...syncCopy, ...syncLocales, ...preferences, ...insights, ...discover, ...discoverControls, ...privacy, ...extensions, ...migration, ...editionsPacks, ...collections, ...profilesPacks, ...duplicateTools, ...notesPacks, ...archivePacks, ...aboutPacks, ...storesPacks, ...journalPacks, ...policyPacks, ...policyPanel, ...recoveryPacks, ...backupPacks, ...backupViews].reduce((n,file)=>n+file.bytes,0) + chapterBytes + searchBytes + commandBytes + deviceRecoveryBytes + restoreToolsBytes + pageArchiveBytes + coverActionsBytes + libraryIdentityBytes + remoteRelinkBytes + supportReportBytes + notesToolsBytes + migrationToolsBytes + extensionRoutesBytes + readerChapterActionsBytes + readerImagePreviewBytes + readerImageFiltersBytes + insightsPageBytes + readerPageBytes + readerPickerBytes + settingsPageBytes + earlierBytes + historyAndDownloadsBytes + startupAttemptsBytes + portableStorageBytes + conditionalProgressBytes + libraryRoutesBytes + localImportBytes + chapterNoticeBytes + readerWakeBytes + readingTranslationsBytes + desktopLaunchBytes + browserSetupPageBytes + roomBytes + shelfBytes + bookShortcutBytes;
  // The tooltip renderer loads on the first eligible hover or keyboard focus.
  const tooltipBytes = javascript.filter(({ file }) => /^Tooltip-[\w-]+\.js$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const largestJavaScript = javascript.sort((a, b) => b.bytes - a.bytes)[0];

  if (chapterTools.length !== 4 || chapterBytes > 15 * 1024) failures.push("Book and download tools must be separate and stay under 15 KiB");
  console.log("Book and download tools: " + chapterBytes + " bytes");
  if (searchRoutes.length !== 6 || searchBytes > 73 * 1024) failures.push("Discover search routes must be separate and stay under 73 KiB");
  console.log("Discover search routes: " + searchBytes + " bytes");
  if (commandBytes > 10 * 1024 || commandCss > 4 * 1024) failures.push("Quick Open and shortcut help exceed the dialog budget");
  console.log("Quick Open and shortcut help: " + commandBytes + " JS bytes, " + commandCss + " CSS bytes");
  // Catalog review reuses the same optional text as both collection dialogs.
  // Charge that shared chunk once, including its English fallback.
  const dialogs = javascript.filter(({ file }) => /^(AddToLibraryDialog|CategoryDialog|BulkCategoryModal|CollectionCopy)-[\w-]+\.js$/.test(path.basename(file)));
  const dialogBytes = dialogs.reduce((sum, item) => sum + item.bytes, 0);
  const spare = limits.libraryRoutesBytes - libraryRoutesBytes
    + limits.deviceRecoveryBytes - deviceRecoveryBytes
    + limits.restoreToolsBytes - restoreToolsBytes
    + limits.coverActionsBytes - coverActionsBytes
    + limits.trackerLoginBytes - trackerLoginBytes;
  // Keep the previous shared capacity check and account separately for the
  // English fallback, language loader and keyboard behavior of the collection dialogs.
  const dialogLimit = Math.min(21 * 1024, spare) + 6 * 1024;
  if (dialogs.length !== 4 || dialogBytes > dialogLimit)
    failures.push("Collection dialogs must be lazy and fit unused tool capacity (" + dialogBytes + " bytes)");
  console.log("Collection dialogs: " + dialogBytes + " bytes, available " + dialogLimit);
  const activity = sizes.filter(({file}) => /^(ActivityPanel|TransferGlyph)-[\w-]+\.(js|css)$/.test(path.basename(file)));
  const activityJs = activity.filter(({file}) => file.endsWith(".js")).reduce((sum,item)=>sum+item.bytes,0);
  const activityCss = activity.filter(({file}) => file.endsWith(".css")).reduce((sum,item)=>sum+item.bytes,0);
  if (activity.length !== 4 || !activityJs || !activityCss || activityJs > 6.5 * 1024 || activityCss > 3 * 1024)
    failures.push("Activity and transfer assets must be separate and fit 6.5 KiB JS and 3 KiB CSS");
  console.log("Activity and transfers:", activityJs, "JS bytes,", activityCss, "CSS bytes");
  const notifications = sizes.filter(({file}) => /^(alertPrompts|NotificationMonitor|NotificationSettings|noticeModel|delivery)-[\w-]+\.(js|css)$/.test(path.basename(file)));
  const alertsJs = notifications.filter(({file}) => file.endsWith(".js")).reduce((sum,item)=>sum+item.bytes,0);
  const alertsCss = notifications.filter(({file}) => file.endsWith(".css")).reduce((sum,item)=>sum+item.bytes,0);
  if (notifications.length !== 6 || !alertsJs || !alertsCss || alertsJs > 26 * 1024 || alertsCss > 1536)
    failures.push("Notification assets must be separate and fit 26 KiB JS and 1.5 KiB CSS");
  console.log("System notifications:", alertsJs, "JS bytes,", alertsCss, "CSS bytes");
  // The desktop transfer adapter is now fetched only for native updater work.
  // Charge it once to its own cap, transferring 2 KiB from the shared budget.
  const updater = javascript.filter(({file})=>/^UpdateTransfer-[\w-]+\.js$/.test(path.basename(file)));
  if (updater.length !== 1 || updater[0].bytes > 3 * 1024) failures.push("Expected one lazy updater adapter within 3 KiB.");
  const updateBytes = updater[0]?.bytes ?? 0;
  console.log("Desktop update transfer:", updateBytes, "bytes");
  const releaseChunks = sizes.filter(({file})=>/^ReleaseReview-[\w-]+\.(js|css)$/.test(path.basename(file)));
  const releaseJs = releaseChunks.filter(({file})=>file.endsWith(".js")).reduce((n,row)=>n+row.bytes,0);
  const releaseCss = releaseChunks.filter(({file})=>file.endsWith(".css")).reduce((n,row)=>n+row.bytes,0);
  const editionsCss = sizes.filter(({file})=>/^(AddToLibraryDialog|SourceMigrationDialog)-[\w-]+\.css$/.test(path.basename(file))).reduce((n,row)=>n+row.bytes,0);
  if(!releaseJs || !releaseCss || !editionsCss || releaseJs>9*1024 || releaseCss>10*1024 || editionsCss>5*1024)
    failures.push("Release review and edition styles must stay lazy and within 9 KiB JS, 10 KiB CSS each");
  console.log("Release dialog:",releaseJs,"JS,",releaseCss,"CSS. Edition styles:",editionsCss);
  const yearChunks = sizes.filter(({file}) => /^ReadingYear-[\w-]+\.(js|css)$/.test(path.basename(file)));
  const yearJs = yearChunks.filter(({file})=>file.endsWith(".js")).reduce((n,row)=>n+row.bytes,0);
  const yearCss = yearChunks.filter(({file})=>file.endsWith(".css")).reduce((n,row)=>n+row.bytes,0);
  if(!yearJs || !yearCss || yearJs>6*1024 || yearCss>4*1024)
    failures.push("Year in review must remain lazy and fit 6 KiB JS and 4 KiB CSS.");
  console.log("Year in review:",yearJs,"JS,",yearCss,"CSS");
  const smartAssets = sizes.filter(({file})=>/^(SmartShelves|chapterFacts)-[\w-]+\.(js|css)$/.test(path.basename(file)));
  const smartJs = smartAssets.filter(a=>a.file.endsWith(".js")).reduce((n,a)=>n+a.bytes,0);
  const smartCss = smartAssets.filter(a=>a.file.endsWith(".css")).reduce((n,a)=>n+a.bytes,0);
  // The optional local snapshot scan loads separately from ordinary Library browsing.
  if(smartAssets.length!==3 || !smartJs || !smartCss || smartJs>11*1024 || smartCss>4*1024)
    failures.push("Smart collection editor and chapter checks must stay lazy and fit 11 KiB JS and 4 KiB CSS.");
  console.log("Smart collection editor:",smartJs,"JS,",smartCss,"CSS");
  const reports = sizes.filter(({file})=>/^UpdateReport-[\w-]+\.(js|css)$/.test(path.basename(file)));
  const reportJs = reports.find(a=>a.file.endsWith(".js"))?.bytes;
  const reportCss = reports.find(a=>a.file.endsWith(".css"))?.bytes;
  if(!reportJs || !reportCss || reportJs>9*1024 || reportCss>2*1024)
    failures.push("Library check report must stay lazy and fit 9 KiB JS and 2 KiB CSS.");
  console.log("Library check report:",reportJs,"JS,",reportCss,"CSS");
  const sample = sizes.filter(({file})=>/^EditionSample-[\w-]+\.(js|css)$/.test(path.basename(file)));
  const sampleJs = sample.find(a=>a.file.endsWith(".js"))?.bytes;
  const sampleCss = sample.find(a=>a.file.endsWith(".css"))?.bytes;
  if (!sampleJs || !sampleCss || sampleJs>6*1024 || sampleCss>3*1024)
    failures.push("Edition sample must stay lazy and fit 6 KiB JS and 3 KiB CSS.");
  console.log("Edition sample:",sampleJs,"JS,",sampleCss,"CSS");
  const desk = sizes.filter(({file})=>/^(ReadingDesk|DeskButton|deskTicket)-[\w-]+\.(js|css)$/.test(path.basename(file)));
  const deskJs = desk.filter(a=>a.file.endsWith(".js")).reduce((n,a)=>n+a.bytes,0);
  const deskCss = desk.find(a=>a.file.endsWith(".css"))?.bytes;
  if (!desk.some(a=>a.file.endsWith(".js") && path.basename(a.file).startsWith("ReadingDesk-")) || !deskCss || deskJs>10*1024 || deskCss>3*1024)
    failures.push("Reading desk must stay lazy and fit 10 KiB JS and 3 KiB CSS.");
  console.log("Reading desk:",deskJs,"JS,",deskCss,"CSS");
  const lookout = sizes.filter(({file}) => /^Lookout-[\w-]+\.(js|css)$/.test(path.basename(file)));
  const lookoutJs = lookout.find(a=>a.file.endsWith(".js"))?.bytes ?? 0;
  const lookoutCss = lookout.find(a=>a.file.endsWith(".css"))?.bytes ?? 0;
  if (!lookoutJs || !lookoutCss || lookoutJs > 5 * 1024 || lookoutCss > 3.5 * 1024)
    failures.push("Expected a separate Lookout within 5 KiB JS and 3.5 KiB CSS");
  console.log("Connection Lookout:", lookoutJs, "JS,", lookoutCss, "CSS");
  const spirit=sizes.filter(({file})=>/^SpiritIllustration-[\w-]+\.(js|css)$/.test(path.basename(file)));
  const spiritJs=spirit.find(a=>a.file.endsWith(".js"))?.bytes;
  const spiritCss=spirit.find(a=>a.file.endsWith(".css"))?.bytes;
  if(!spiritJs || !spiritCss || spiritJs>10*1024 || spiritCss>1536)
    failures.push("Seasonal illustrations must stay lazy and fit 10 KiB JS and 1.5 KiB CSS.");
  console.log("Empty illustrations:",spiritJs,"JS,",spiritCss,"CSS");
  const labels=sizes.filter(({file})=>/^(LabelIndex|EditLabel|useLabels|labelStorage|labels)-[\w-]+\.(js|css)$/.test(path.basename(file)));
  const labelJs=labels.filter(a=>a.file.endsWith(".js")).reduce((n,a)=>n+a.bytes,0);
  const labelCss=labels.filter(a=>a.file.endsWith(".css")).reduce((n,a)=>n+a.bytes,0);
  if(!labelJs || !labelCss || labelJs>9*1024 || labelCss>2304)failures.push("Device labels must stay within their lazy budget.");
  console.log("Bookmark labels:",labelJs,"JS,",labelCss,"CSS");
  const references=sizes.filter(({file})=>/^(referenceWindow-[\w-]+\.js|reference\.(html|js|css))$/.test(path.basename(file)));
  const refBytes=references.reduce((total,item)=>total+item.bytes,0);
  const refJs=references.filter(item=>item.file.endsWith(".js")).reduce((total,item)=>total+item.bytes,0);
  // The isolated chapter surface includes decoded-page receipts, guarded saves and retry.
  if(references.length!==4 || refBytes>18*1024 || refJs>15*1024)failures.push("Chapter windows must stay separate within 18 KiB and 15 KiB JS");
  console.log("Reference window:",refBytes,"bytes including",refJs,"JS");
  const pageTransport=javascript.filter(item=>/^downloadPage-[\w-]+\.js$/.test(path.basename(item.file)));
  const transferBytes=pageTransport.reduce((sum,item)=>sum+item.bytes,0);
  if(pageTransport.length!==1 || transferBytes>5*1024)failures.push("Image recovery must stay lazy and fit 5 KiB");
  console.log("Image recovery:",transferBytes,"JS bytes");
  const optionalBytes = updateBytes - 2 * 1024 + lookoutJs + transferBytes + refJs + labelJs + (spiritJs??0) + deskJs + (sampleJs ?? 0) + (reportJs ?? 0) + smartJs + yearJs + releaseJs + alertsJs + activityJs + dialogBytes + lazyToolsBytes + setupGuideBytes + externalOpenAndBadgingBytes + trackerLoginBytes + tooltipBytes + updatesJsBytes + trackerPanelBytes + bookOrganizationBytes;
  const downloadsVisualBytes = sizes.filter(({file}) => /^(dusk-[\w-]+\.svg|DownloadsPage-[\w-]+\.css)$/.test(path.basename(file))).reduce((sum,item) => sum + item.bytes, 0);
  const insightsCssBytes = sizes.filter(({ file }) => /^InsightsPage-[\w-]+\.css$/.test(path.basename(file))).reduce((sum, item) => sum + item.bytes, 0);
  const extensionStyles = sizes.find(({file})=>/^ExtensionsPage-[\w-]+\.css$/.test(path.basename(file)))?.bytes;
  if(!extensionStyles || extensionStyles>2048)failures.push("Extension feedback styles must stay lazy and fit 2 KiB.");
  // The worker lists these lazy assets for offline use. Count only their
  // literal filenames here. The original JS, CSS and individual pack caps
  // still apply, and an omitted offline translation fails this check.
  const worker = await readFile(path.join(root, "sw.js"), "utf8");
  let offlineNames = 0;
  for (const { file } of [...journalPacks, ...storesPacks, ...aboutPacks, ...archivePacks, ...notesPacks, ...syncCopy, ...syncLocales, ...trackerLocales, ...importLocales]) {
    const name = JSON.stringify(path.basename(file));
    if (!worker.includes(name)) failures.push("Offline translation missing: " + name);
    else offlineNames += Buffer.byteLength(name);
  }
  if (offlineNames > 1728) failures.push("Offline History, About, archive, notes, Stores, tracking, imports and sync filenames exceed 1728 bytes");
  console.log("Offline History, About, archive, notes, Stores, tracking, imports and sync filenames:", offlineNames, "bytes");
  const sharedBytes = totalBytes - lookoutCss - Math.min(offlineNames, 1728) - restoreStyles - (refBytes - refJs) - labelCss - (extensionStyles??0) - (spiritCss??0) - (deskCss ?? 0) - (sampleCss ?? 0) - (reportCss ?? 0) - smartCss - yearCss - releaseCss - editionsCss - alertsCss - activityCss - insightsCssBytes - commandCss - licenseNoticeBytes - optionalBytes - readerChromeBytes - updatesCssBytes - bookDetailsCssBytes - downloadsVisualBytes;
  if (downloadsVisualBytes > limits.downloadsVisualBytes) failures.push(`Downloads illustration and styles are ${downloadsVisualBytes} bytes`);
  console.log("Shared budget headroom:",limits.totalBytes-sharedBytes,limits.javascriptBytes-javascriptBytes+optionalBytes);
  if (sharedBytes > limits.totalBytes) failures.push(`application output excluding lazy tools is ${sharedBytes} bytes`);
  if (tooltipBytes > limits.tooltipBytes) failures.push("Tooltip renderer is " + tooltipBytes + " bytes");
  if (readerChromeBytes + readerPickerBytes > limits.readerChromeBytes) failures.push(`Reader controls and chapter picker are ${readerChromeBytes + readerPickerBytes} bytes`);
  if (licenseNoticeBytes > limits.licenseNoticeBytes) failures.push(`runtime license notices are ${licenseNoticeBytes} bytes`);
  if (identityBytes > limits.identityBytes) failures.push(`identity artwork is ${identityBytes} bytes`);
  if (javascriptBytes - optionalBytes > limits.javascriptBytes) failures.push(`JavaScript output excluding lazy tools is ${javascriptBytes - optionalBytes} bytes`);
  if (deviceRecoveryBytes > limits.deviceRecoveryBytes) failures.push(`device recovery is ${deviceRecoveryBytes} bytes`);
  if (!restoreStyles || restoreToolsBytes + restoreStyles > limits.restoreToolsBytes)
    failures.push(`Restore tools must stay lazy and fit 8 KiB including styles (${restoreToolsBytes} JS + ${restoreStyles} CSS)`);
  if (pageArchiveBytes > limits.pageArchiveBytes) failures.push(`CBZ export is ${pageArchiveBytes} bytes`);
  if (coverActionsBytes > limits.coverActionsBytes) failures.push(`Cover actions are ${coverActionsBytes} bytes`);
  if (!libraryIdentityBytes || libraryIdentityBytes > limits.libraryIdentityBytes) failures.push(`Library identity tools are ${libraryIdentityBytes} bytes`);
  if (remoteRelinkBytes > limits.remoteRelinkBytes) failures.push(`Remote library address tools are ${remoteRelinkBytes} bytes`);
  if (supportReportBytes > limits.supportReportBytes) failures.push(`Support report tools are ${supportReportBytes} bytes`);
  if (notesToolsBytes > limits.notesToolsBytes) failures.push(`Book note tools are ${notesToolsBytes} bytes`);
  if (migrationToolsBytes > limits.migrationToolsBytes) failures.push(`Source migration tools are ${migrationToolsBytes} bytes`);
  if (extensionRoutesBytes > limits.extensionRoutesBytes) failures.push(`Extensions and Stores routes are ${extensionRoutesBytes} bytes`);
  if (readerChapterActionsBytes > limits.readerChapterActionsBytes) failures.push(`Reader chapter actions are ${readerChapterActionsBytes} bytes`);
  if (!readerImageFiltersBytes || readerImageFiltersBytes > limits.readerImageFiltersBytes) failures.push("Reader image filters are " + readerImageFiltersBytes + " bytes");
  if (readerImagePreviewBytes > limits.readerImagePreviewBytes) failures.push(`Reader image preview is ${readerImagePreviewBytes} bytes`);
  if (!updatesJsBytes || updatesJsBytes + updatesCssBytes > limits.updatesRouteBytes) failures.push("Updates route is " + (updatesJsBytes + updatesCssBytes) + " bytes");
  if (!insightsCssBytes || insightsCssBytes > limits.insightsCssBytes) failures.push(`Expected separate Statistics styles within ${limits.insightsCssBytes} bytes, got ${insightsCssBytes}`);
  if (insightsPageBytes > limits.insightsPageBytes) failures.push(`Upcoming and Statistics routes are ${insightsPageBytes} bytes`);
  if (localImportBytes > limits.localImportBytes) failures.push(`Local import is ${localImportBytes} bytes`);
  if (chapterNoticeBytes > limits.chapterNoticeBytes) failures.push(`Chapter notice tools are ${chapterNoticeBytes} bytes`);
  if (readerWakeBytes > limits.readerWakeBytes) failures.push(`Reader wake support is ${readerWakeBytes} bytes`);
  if (desktopLaunchBytes > limits.desktopLaunchBytes) failures.push(`Desktop launch support is ${desktopLaunchBytes} bytes`);
  if (!browserSetupPageBytes || !roomBytes || !shelfBytes || browserSetupPageBytes + roomBytes + shelfBytes > limits.setupBytes) failures.push(`Setup guide, onboarding and first shelf must all be lazy and fit the setup budget (${browserSetupPageBytes} + ${roomBytes} + ${shelfBytes} bytes)`);
  if (!bookShortcutBytes || bookShortcutBytes > limits.bookShortcutBytes) failures.push(`Book shortcut support is ${bookShortcutBytes} bytes`);
  if (readingTranslations.length !== 10 || readingTranslations.some(({ bytes }) => bytes > limits.readingTranslationPerLanguageBytes)) {
    failures.push(`Expected ten separate reading translations within ${limits.readingTranslationPerLanguageBytes} bytes each.`);
  }
  if (setupGuideTranslations.length !== 9 || setupGuideTranslations.some(({ bytes }) => bytes > limits.setupGuideTranslationBytes)) {
    failures.push(`Expected nine lazy setup translations within ${limits.setupGuideTranslationBytes} bytes each.`);
  }
  if (externalOpenAndBadgingBytes > limits.externalOpenAndBadgingBytes) failures.push(`External open and update badge support is ${externalOpenAndBadgingBytes} bytes`);
  if (readerPageBytes > limits.readerPageBytes) failures.push(`Reader route is ${readerPageBytes} bytes`);
  if (!trackerLoginBytes || trackerLoginBytes > limits.trackerLoginBytes) failures.push(`Tracker sign-in is ${trackerLoginBytes} bytes`);
  if (settingsPageBytes > limits.settingsPageBytes) failures.push(`Settings route is ${settingsPageBytes} bytes`);
  if (historyAndDownloadsBytes > limits.historyAndDownloadsBytes) failures.push(`History and Downloads routes are ${historyAndDownloadsBytes} bytes`);
  if (!bookDetailsCssBytes || bookDetailsCssBytes > limits.bookDetailsCssBytes) failures.push("Book Details styles are " + bookDetailsCssBytes + " bytes");
  if (!bookOrganizationBytes || bookOrganizationBytes > limits.bookOrganizationBytes) failures.push("Book organization dialogs are " + bookOrganizationBytes + " bytes");
  if (!trackerPanelBytes || trackerPanelBytes > limits.trackerPanelBytes) failures.push("Tracking dialog is " + trackerPanelBytes + " bytes");
  if (libraryRoutesBytes > limits.libraryRoutesBytes) failures.push(`Library and book details routes are ${libraryRoutesBytes} bytes`);
  if (startupAttemptsBytes > limits.startupAttemptsBytes) failures.push(`Startup diagnostics are ${startupAttemptsBytes} bytes`);
  if (portableStorageBytes > limits.portableStorageBytes) failures.push(`Portable storage tools are ${portableStorageBytes} bytes`);
  if (conditionalProgressBytes > limits.conditionalProgressBytes) failures.push(`Conditional progress checks are ${conditionalProgressBytes} bytes`);
  if (largestJavaScript?.bytes > limits.largestJavaScriptBytes) {
    failures.push(`largest JavaScript chunk is ${largestJavaScript.bytes} bytes (${path.basename(largestJavaScript.file)})`);
  }

  console.log(`Build budget: ${files.length} files, ${totalBytes} total bytes, ${javascriptBytes} JavaScript bytes`);
  console.log(`Identity artwork: ${identityBytes} bytes`);
  console.log(`Runtime license notices: ${licenseNoticeBytes} bytes (separate bounded text allowance)`);
  console.log(`Device recovery: ${deviceRecoveryBytes} bytes (separately loaded from Backups)`);
  console.log(`Restore tools: ${restoreToolsBytes} JS + ${restoreStyles} CSS bytes (loaded when reviewing a backup)`);
  console.log(`CBZ export: ${pageArchiveBytes} bytes (loaded when exporting a chapter)`);
  console.log(`Cover actions: ${coverActionsBytes} bytes (loaded on book details)`);
  console.log(`Library identity tools: ${libraryIdentityBytes} bytes (loaded in Connection settings)`);
  console.log(`Remote library address tools: ${remoteRelinkBytes} bytes (loaded in Connection settings)`);
  console.log(`Support report tools: ${supportReportBytes} bytes (loaded with diagnostics)`);
  console.log(`Book note tools: ${notesToolsBytes} bytes (loaded with notes and migration review)`);
  console.log(`Source migration tools: ${migrationToolsBytes} bytes (loaded on demand)`);
  console.log(`Extensions and Stores routes: ${extensionRoutesBytes} bytes (loaded on demand)`);
  console.log(`Reader chapter actions: ${readerChapterActionsBytes} bytes (loaded with reader controls)`);
  console.log("Reader image filters: " + readerImageFiltersBytes + " bytes (loaded when opening Filters)");
  console.log(`Reader image preview: ${readerImagePreviewBytes} bytes (loaded when opening an image)`);
  console.log("Updates route: " + (updatesJsBytes + updatesCssBytes) + " bytes");
  console.log(`Upcoming and Statistics: ${insightsPageBytes} JS and ${insightsCssBytes} CSS bytes (separate allowance for the lazy route)`);
  console.log(`Local import: ${localImportBytes} bytes (loaded when opening local import)`);
  console.log(`Chapter notices: ${chapterNoticeBytes} bytes (loaded with notice settings or when enabled)`);
  console.log(`Reader wake: ${readerWakeBytes} bytes (loaded when enabled)`);
  console.log(`Reader route: ${readerPageBytes} bytes (separate allowance for the lazy route)`);
  console.log(`Reader controls and chapter picker: ${readerChromeBytes + readerPickerBytes} bytes`);
  console.log(`Settings route: ${settingsPageBytes} bytes (separate allowance for the lazy route)`);
  console.log(`Tracker sign-in: ${trackerLoginBytes} bytes (loaded on sign-in)`);
  console.log(`History and Downloads routes: ${historyAndDownloadsBytes} bytes`);
  console.log(`Library and book details routes: ${libraryRoutesBytes} bytes`);
  console.log(`Lazy setup screens: ${roomBytes} bytes onboarding, ${shelfBytes} bytes first shelf, ${browserSetupPageBytes} bytes guide`);
  console.log(`Startup diagnostics: ${startupAttemptsBytes} bytes`);
  console.log(`Portable storage tools: ${portableStorageBytes} bytes`);
  console.log(`Conditional progress checks: ${conditionalProgressBytes} bytes`);
  if (largestJavaScript) console.log(`Largest JavaScript chunk: ${path.basename(largestJavaScript.file)} (${largestJavaScript.bytes} bytes)`);

  if (failures.length) {
    console.error(`Build budget exceeded: ${failures.join("; ")}`);
    process.exit(1);
  }
} catch (error) {
  console.error(`Could not inspect dist/: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

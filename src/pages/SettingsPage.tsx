import { usePreferenceCopy } from "../locales/preferences/usePreferenceCopy";
import { unsupportedLogin, useProfileCopy } from "../locales/profiles/useProfileCopy";
import {SettingsIndex} from "./SettingsIndex";
import {signal as alertSignal} from "../notifications/signal";
import { SettingsActivitySlot } from "../components/settings/SettingsActivity";
import { ProfileSwitcher } from "../components/layout/ProfileSwitcher";
import { useProgressBackend } from "../hooks/useProgressSynchronization";
import { isCurrentProgressBackend } from "../api/suwayomi/progressSync";
import { FormEvent, lazy, Suspense, useEffect, useState, useMemo, useRef, useLayoutEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Palette, BookOpen, Library, Compass, ChartNoAxesColumn, LockKeyhole, HardDrive, Archive, SlidersHorizontal, Info, ArrowLeft, Monitor, Globe, Search,
  CheckCircle2,
  Loader2,
  ServerCrash,
  Save,
  Activity,
  Upload,
  Download,
  Layout,
  Plus,
  Trash2,
  Edit2,
  Server,
  AlertCircle,
  X,
} from "lucide-react";
import { isTauri, useSettingsStore, managedProfileId } from "../stores/useSettingsStore";
import { createGraphqlClient } from "../api/graphql/client";
import { matchesProfile, profileAddress, profileList, importProfiles } from "../components/settings/serverProfiles";
import { validateServerBaseUrl } from "../config/server";
import { showBrowserAddressHint } from "../components/settings/browserAddressHint";
import { getErrorMessage } from "../api/suwayomi/errors";
import { useDownloadStore } from "../stores/useDownloadStore";

import { SettingsStatusPanel } from "../components/settings/SettingsStatusPanel";
import { StorageLocations } from "../components/settings/StorageLocations";
import { withRestoreLock, beginLibraryRestore, checkRestoreCanStart, recordLibraryRestore, finishLibraryRestore } from "../api/suwayomi/restoreIdentity";
import type { BackupMessage } from "../components/settings/BackupSettingsPanel";
import { useFeedback } from "../components/ui/FeedbackProvider";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { SettingsSearch } from "../components/settings/SettingsSearch";
import { SETTINGS_TABS, SETTINGS_TAB_TRANSLATIONS, settingsControls, type SettingResult, type SettingsSection } from "../components/settings/settingsSearchIndex";
import { useTranslation } from "../hooks/useTranslation";
import { AdvancedSettingsPanel } from "../components/settings/AdvancedSettingsPanel";
import { AppearanceSettingsPanel } from "../components/settings/AppearanceSettingsPanel";
import { BrowseSettingsPanel } from "../components/settings/BrowseSettingsPanel";
import { DownloadSettingsPanel } from "../components/settings/DownloadSettingsPanel";
import { ReaderSettingsPanel } from "../components/settings/ReaderSettingsPanel";
const OfflineSettingsPanel = lazy(() => import("../components/settings/OfflineSettingsPanel"));
const EarlierLibraryData = lazy(() => import("../components/settings/EarlierLibraryData"));
const AboutSettingsPanel = lazy(() => import("../components/settings/AboutSettingsPanel"));
const LibrarySettingsPanel = lazy(() => import("../components/settings/LibrarySettingsPanel"));
import { PrivacySettingsPanel } from "../components/settings/PrivacySettingsPanel";
import { validateBackupFile } from "../components/settings/backupValidation";
import { RESTORE_BACKUP_MUTATION_KEY, waitForRestoreStatus } from "../components/settings/backupRestore";
import { fetchAllLibrary } from "../api/library/fetchAllLibrary";
import { backupErrorMessage, LibraryBackupError, type ManualBackupScope } from "../api/suwayomi/backupStorage";
import { createLibraryBackup, exportLibraryBackup, restoreWithSafetyBackup } from "../api/suwayomi/libraryBackups";
import { normalizeCacheServerUrl } from "../api/suwayomi/offlineCache";
import type { RestoreSelection } from "../api/suwayomi/backupUpload";
import { progressBackend } from "../api/suwayomi/backendIdentity";
import { verifyLibraryIdentity } from "../api/suwayomi/libraryIdentity";
import { useModalFocus } from "../hooks/useModalFocus";
import { backupOwner, checkBackupOwner } from "../api/suwayomi/backupOwner";
import { useDesktopAuthRevision } from "../api/suwayomi/desktopAuth";

const BackupSettingsPanel = lazy(() => import("../components/settings/BackupSettingsPanel").then(module => ({default:module.BackupSettingsPanel})));
const DesktopSignIn = lazy(() => import("../components/settings/DesktopSignIn"));
const RestoreBackupDialog = lazy(() => import("../components/settings/RestoreBackupDialog"));
const LibraryIdentityPanel = lazy(() => import("../components/settings/LibraryIdentityPanel"));
const SupportReport = lazy(() => import("../components/settings/SupportReport"));
const ReadingInsights = lazy(() => import("../features/insights/InsightsPage"));

type RestoreDraft = { owner:string; profile:string; file: File; server: string; endpoint: string; client: ReturnType<typeof createGraphqlClient>; marker: string; libraryName: string };

function describeMissing(kind: string, entries: { name: string }[]) {
  if (!entries.length) return "";
  const names = entries.slice(0, 5).map(({ name }) => name || "Unnamed").join(", ");
  return `Missing ${kind} include ${names}${entries.length > 5 ? ` and ${entries.length - 5} more` : ""}.`;
}

import "./settings.css";

const icons = { appearance: Palette, reader: BookOpen, library: Library, statistics: ChartNoAxesColumn, browse: Compass,
  privacy: LockKeyhole, offline: HardDrive, backup: Archive, connection: Server, advanced: SlidersHorizontal, about: Info };
const groups: Partial<Record<SettingsSection, "alerts_personal"|"alerts_collection"|"alerts_data">> = { appearance:"alerts_personal", library:"alerts_collection", offline:"alerts_data" };

function SettingsPage({ windowed = false }: { windowed?: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  // A resize may already have dismissed the select. More than one
  // Escape can arrive before BrowserRouter commits the return to Library.
  const leaving = useRef<string>();
  const close = () => {
    if (leaving.current === location.key) return;
    leaving.current = location.key;
    if (windowed) navigate(-1);
    else navigate("/library", { replace: true });
  };
  const [indexOpen, showIndex] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const palette = useSettingsStore(state => state.colorPalette);
  function openIndex(find: boolean) {
    showIndex(true);
    requestAnimationFrame(() => (find ? search.current : document.getElementById("settings-tab-" + activeTab))?.focus());
  }
  const modal = useModalFocus(true, close);
  const content = useRef<HTMLDivElement>(null);
  const { section } = useParams<{ section?: string }>();
  const storageOwner = useProgressBackend();
  const { confirm, notify } = useFeedback();
  const {
    serverBaseUrl,
    setServerBaseUrl,
    testConnection,
    connectionStatus,
    errorMessage,
    profiles,
    activeProfileId,
    addProfile,
    updateProfile,
    deleteProfile,
    setActiveProfileId,
    mockMode,
  } = useSettingsStore();

  const managedLibraryProfileId = useSettingsStore(managedProfileId);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [profileNameInput, setProfileNameInput] = useState("");
  const [profileUrlInput, setProfileUrlInput] = useState("");
  const [isAddingNew, setIsAddingNew] = useState(false);



  const activeTab = SETTINGS_TABS.includes(section as SettingsSection) ? section as SettingsSection : "appearance";
  const sharedLabels = usePreferenceCopy();
  const { copy: profileText, message: profileMessage } = useProfileCopy(activeTab === "connection");
  const [backupMessage, setBackupMessage] = useState<BackupMessage | null>(null);
  const [restoreDraft, setRestoreDraft] = useState<RestoreDraft | null>(null);
  const auth = useDesktopAuthRevision();
  useEffect(() => {setBackupMessage(null); setRestoreDraft(null);}, [serverBaseUrl, activeProfileId, auth]);

  useLayoutEffect(() => {
    showIndex(false);
    if (content.current && !location.hash) content.current.scrollTop = 0;
  }, [activeTab, location.hash, windowed]);

  useEffect(() => {
    const tabId = "settings-tab-" + activeTab;
    const id = location.hash.slice(1) || (location.state?.settingsSectionFocus === activeTab ? tabId : "");
    if (id !== tabId && !settingsControls.some((entry) => entry.id === id && entry.section === activeTab)) return;
    const container = content.current;
    if (!container) return;
    const events = new AbortController();
    const stop = () => {
      events.abort();
      mutations.disconnect();
      resize.disconnect();
    };
    // A search result can move out of view as earlier sections finish loading.
    // Follow only its layout. Never reclaim focus or undo deliberate scrolling.
    const keepVisible = () => {
      const target = document.activeElement;
      if (target?.id !== id) return stop();
      target.scrollIntoView({block:"nearest", behavior:"instant"});
    };
    const resize = new ResizeObserver(keepVisible);
    let revealed = false;
    const reveal = () => {
      const target = document.getElementById(id);
      if (!target || target.matches(":disabled,[aria-disabled='true']") || !target.getClientRects().length) return false;
      mutations.disconnect();
      target.focus({preventScroll:true});
      target.scrollIntoView({block:"center",behavior:"instant"});
      if (container.contains(target) && container.lastElementChild) {
        target.addEventListener("blur", stop, {signal:events.signal});
        revealed = true;
        // In a hidden WebView a resize callback may wait for the next paint.
        mutations.observe(container,{childList:true,subtree:true});
        resize.observe(container.lastElementChild);
      }
      return true;
    };
    const mutations = new MutationObserver(() => {
      if (revealed) keepVisible();
      else if (initial !== document.activeElement) stop();
      else reveal();
    });
    if (!reveal()) {
      const fallback = document.getElementById(tabId);
      (fallback?.getClientRects().length ? fallback : heading.current)?.focus({preventScroll:true});
      mutations.observe(container,{childList:true,subtree:true,attributes:true,attributeFilter:["disabled","aria-disabled"]});
    }
    const initial = document.activeElement;
    for (const name of ["wheel","pointerdown","keydown"]) container.addEventListener(name, stop, {capture:true,passive:true,signal:events.signal});
    const timer = setTimeout(stop, 3000);
    return () => {clearTimeout(timer);stop()};
  }, [activeTab, location.hash, location.key, location.state]);

  const openSetting = (result: SettingResult) => {
    showIndex(false);
    navigate({ pathname: "/settings/" + result.section, hash: result.id ? "#" + result.id : "" },
      { replace: windowed, state: { ...location.state, settingsSectionFocus: result.id ? undefined : result.section } });
  };
  
  const { 
    cachedChapters, 
    activeDownloads,
    loadCachedChapters, 
    clearAll, 
    storageUsage, 
    storageQuota 
  } = useDownloadStore();

  useEffect(() => {
    void loadCachedChapters();
  }, [loadCachedChapters]);



  const queryClient = useQueryClient();

  const graphqlEndpoint = useMemo(() => {
    const address = validateServerBaseUrl(serverBaseUrl);
    return address.valid ? `${address.normalizedUrl}/api/graphql` : "";
  }, [serverBaseUrl]);

  // The transport captures a library marker. Reconnects can change that marker
  // without changing the URL. Existing restore drafts keep their original client.
  const libraryId = storageOwner?.libraryId;
  const sdk = useMemo(() => graphqlEndpoint || mockMode
    ? createGraphqlClient(graphqlEndpoint, { libraryId: libraryId ?? null }, mockMode ? "demo" : "live")
    : undefined, [graphqlEndpoint, mockMode, libraryId]);


  const activeProfile = useMemo(() => {
    return profiles.find(p => p.id === activeProfileId) || profiles[0];
  }, [profiles, activeProfileId]);

  const handleSelectProfile = (id: string) => {
    setActiveProfileId(id);
    queryClient.clear();
    setEditingProfileId(null);
    setIsAddingNew(false);
  };

  const reviewedAddress = (id?:string) => {
    try {
      const url = profileAddress(profileUrlInput);
      if (profiles.some(p => p.id !== id && matchesProfile(p, url))) throw Error("This address already has a profile.");
      if (id && id === managedLibraryProfileId && profiles.find(p => p.id === id)?.url !== url)
        throw Error("Desktop manages this address. Create a new profile for a different server.");
      return url;
    } catch (error) { notify((error as Error).message,"error"); }
  };

  const handleAddNewProfile = (e: FormEvent) => {
    e.preventDefault();
    if (!profileNameInput.trim() || !profileUrlInput.trim()) return;
    const url = reviewedAddress();
    if (!url) return;
    addProfile(profileNameInput.trim(), url);
    queryClient.clear();
    setProfileNameInput("");
    setProfileUrlInput("");
    setIsAddingNew(false);
  };

  const handleSaveProfileEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingProfileId) return;
    if (!profileNameInput.trim() || !profileUrlInput.trim()) return;
    const url = reviewedAddress(editingProfileId);
    if (!url) return;
    updateProfile(editingProfileId, profileNameInput.trim(), url);
    if (editingProfileId === activeProfileId) {
      queryClient.clear();
    }
    setEditingProfileId(null);
    setProfileNameInput("");
    setProfileUrlInput("");
  };

  const startEditProfile = (p: { id: string; name: string; url: string }) => {
    setEditingProfileId(p.id);
    setProfileNameInput(p.name);
    setProfileUrlInput(p.url);
    setIsAddingNew(false);
  };

  const cancelProfileEdit = () => {
    setEditingProfileId(null);
    setIsAddingNew(false);
    setProfileNameInput("");
    setProfileUrlInput("");
  };

  // Mutation: Create Backup
  const { mutate: createBackup, isPending: creatingBackup } = useMutation({
    mutationFn: async ({scope,owner,expectedMarker}: {scope:ManualBackupScope;owner:string;expectedMarker?:string}) => {
      if (mockMode || !sdk) throw new LibraryBackupError("Connect to Suwayomi before creating a backup.");
      checkBackupOwner(owner);
      if (!expectedMarker) throw new LibraryBackupError("Reconnect before exporting this library.");
      const backup = await createLibraryBackup(sdk, serverBaseUrl, "manual", { scope,expectedMarker,check:()=>checkBackupOwner(owner) });
      checkBackupOwner(owner);
      try { await exportLibraryBackup(backup.serverBaseUrl, backup.id,()=>checkBackupOwner(owner)); }
      catch (error) { throw new LibraryBackupError(`The backup is retained in Saved backups, but export could not start. Export “${backup.fileName}” again from the list.`, { cause: error }); }
      return backup;
    },
    onMutate: () => {
      setBackupMessage({ kind: "info", text: "Saving and verifying the backup on this device…" });
    },
    onSuccess: (backup,{owner}) => {
      if (backupOwner()!==owner) return;
      if (normalizeCacheServerUrl(useSettingsStore.getState().serverBaseUrl) !== backup.serverBaseUrl) return;
      setBackupMessage({ kind: "success", text: "Backup saved and verified on this device. Export started; the retained copy is available in Saved backups." });
    },
    onError: (err,{owner}) => {
      if (backupOwner()!==owner) return;
      if(storageOwner)alertSignal("backup",storageOwner);
      setBackupMessage({
        kind: "error",
        text: backupErrorMessage(err, "Failed to create a backup."),
      });
    },
  });

  // Mutation: Restore Backup
  const { mutateAsync: restoreBackup, isPending: restoringBackup } = useMutation({
    mutationKey: RESTORE_BACKUP_MUTATION_KEY,
    mutationFn: async ({ file, server, endpoint, client, marker, libraryName, selection,owner,profile }: RestoreDraft & { selection: RestoreSelection }) => {
      const checkSelectedLibrary = () => {
        checkBackupOwner(owner);
        const current = useSettingsStore.getState();
        if (current.mockMode || normalizeCacheServerUrl(current.serverBaseUrl) !== normalizeCacheServerUrl(server)) {
          throw new LibraryBackupError("The selected server changed. Select the backup again for the current server.");
        }
      };
      checkSelectedLibrary();
      checkRestoreCanStart();

      await verifyLibraryIdentity(server, { marker });
      const { restoreBackupUpload, validateBackupUpload } = await import("../api/suwayomi/backupUpload");
      checkSelectedLibrary();
      const validation = await validateBackupUpload(endpoint, file,undefined,checkSelectedLibrary);
      const { flags, sections } = selection;
      const warnings = [
        flags.includeManga && describeMissing("sources", validation.missingSources),
        flags.includeTracking && describeMissing("trackers", validation.missingTrackers),
      ].filter(Boolean).join(" ");
      checkSelectedLibrary();
      if (!await confirm({
        title: t(warnings ? "restore_confirm_missing" : "restore_confirm"),
        detail: t("restore_confirm_detail", { sections: sections.join(", "), file: file.name, library: libraryName }) + (warnings ? ` ${warnings} ${t("restore_warning_providers")}` : ""),
        confirmLabel: t(warnings ? "restore_accept_missing" : "restore_accept"),
        cancelLabel: t("cancel"),
        danger: true,
      })) return null;
      checkSelectedLibrary();
      await verifyLibraryIdentity(server, { marker });
      setBackupMessage({ kind: "info", text: "Saving and verifying a safety backup before restore…" });
      return restoreWithSafetyBackup(
        () => createLibraryBackup(client, server, "safety", {expectedMarker:marker,check:checkSelectedLibrary}),
        async (safetyBackup) => withRestoreLock(async () => {
          checkSelectedLibrary();
          if (safetyBackup.libraryId !== marker) throw new LibraryBackupError("The safety copy belongs to a different library. Restore stopped.");
          await verifyLibraryIdentity(server, { marker });
          checkSelectedLibrary();
          if (normalizeCacheServerUrl(useSettingsStore.getState().serverBaseUrl) === normalizeCacheServerUrl(server)) {
            setBackupMessage({ kind: "info", text: "Safety backup saved and verified. Restoring the selected file…" });
          }
          const retainedMarker = flags.includeManga || flags.includeClientData ? undefined : marker;
          const token = beginLibraryRestore(server, retainedMarker, {profile,originalMarker:marker});
          const restore = await restoreBackupUpload(endpoint, file, undefined, flags, checkSelectedLibrary);
          recordLibraryRestore(server, token, restore.id);
          const result = await waitForRestoreStatus((id) => {checkSelectedLibrary(); return client.GetRestoreStatus({ id }, undefined, AbortSignal.timeout(10000));}, restore.id);
          checkSelectedLibrary();
          if (result.completed) { await finishLibraryRestore(server, token,checkSelectedLibrary); checkSelectedLibrary(); if (normalizeCacheServerUrl(useSettingsStore.getState().serverBaseUrl) === normalizeCacheServerUrl(server) && !useSettingsStore.getState().mockMode) useSettingsStore.setState({ connectionStatus: "connected", errorMessage: "" }); }
          return result;
        }),
      );
    },
    onMutate: () => {
      setBackupMessage({ kind: "info", text: "Checking the backup with Suwayomi…" });
    },
    onSuccess: (restored, draft) => {
      if (draft.owner !== backupOwner()) return;
      if (!restored) { setBackupMessage(null); return; }
      const { result, safetyBackup } = restored;
      if (normalizeCacheServerUrl(useSettingsStore.getState().serverBaseUrl) !== safetyBackup.serverBaseUrl) return;
      setBackupMessage({
        kind: result.completed ? "success" : "info",
        text: result.completed
          ? `Backup restored by Suwayomi${result.status?.totalManga ? ` (${result.status.mangaProgress}/${result.status.totalManga} titles processed)` : ""}. Check titles and progress for any skipped records. The safety backup is retained in Saved backups.`
          : result.status
            ? "Restore is still running in Suwayomi. Keep the server running. The safety backup is retained in Saved backups."
            : "Suwayomi no longer has a restore result. Review the current library in Restore recovery. The safety backup is retained in Saved backups.",
      });
      if (result.completed) void queryClient.invalidateQueries();
      if (result.completed) notify("Backup restored by Suwayomi. Check your books and progress for skipped records. Your safety copy is in Saved backups.", "success");
    },
    onError: (err, draft) => {
      if (draft.owner !== backupOwner()) return;
      setBackupMessage({
        kind: "error",
        text: backupErrorMessage(err, "Failed to restore the backup."),
      });
    },
  });

  const requestBackupRestore = async (file: File) => {
    if (restoreDraft || restoringBackup) return;
    if (!sdk || mockMode) {
      setBackupMessage({ kind: "error", text: "Connect to Suwayomi before restoring a backup." });
      return;
    }
    const server = serverBaseUrl;
    const owner = backupOwner();
    const marker = progressBackend(server).libraryId;
    const validationError = await validateBackupFile(file);
    if (owner !== backupOwner()) return;
    if (validationError) {
      setBackupMessage({ kind: "error", text: validationError });
      return;
    }
    if (!marker || progressBackend(server).libraryId!==marker) {
      setBackupMessage({ kind: "error", text: "Reconnect to verify the library before restoring a backup." });
      return;
    }

    setRestoreDraft({ owner,profile:activeProfileId,file, server, endpoint: graphqlEndpoint, client: sdk, marker, libraryName: activeProfile?.name || server });
  };

  const selectRestoreSections = (selection: RestoreSelection | null) => {
    if (selection && restoreDraft) void restoreBackup({ ...restoreDraft, selection }).catch(() => undefined);
    setRestoreDraft(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) await requestBackupRestore(file);
  };

  const exportLibraryCsv = async () => {
    try {
      if (!sdk) throw new Error("Connect to Suwayomi before exporting the library.");
      const mangas = await fetchAllLibrary(sdk, { inLibrary: { equalTo: true } });
      const escape = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
      const rows = [["Title", "Unread chapters", "Downloaded chapters"], ...mangas.filter(Boolean).map((manga) => [manga!.title, manga!.unreadCount, manga!.downloadCount])];
      const blob = new Blob([rows.map((row) => row.map(escape).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `yomikura-library-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      notify(`${mangas.length} library titles exported.`, "success");
    } catch (error) {
      notify(`Library export failed: ${getErrorMessage(error)}`, "error");
    }
  };

  const handleExportProfiles = () => {
    try {
      const dataStr = JSON.stringify(profileList(profiles), null, 2);
      const dataUri = 'data:application/json;charset=utf-8,'+ encodeURIComponent(dataStr);
      
      const exportFileDefaultName = 'yomikura_profiles.json';
      
      const linkElement = document.createElement('a');
      linkElement.setAttribute('href', dataUri);
      linkElement.setAttribute('download', exportFileDefaultName);
      linkElement.click();
    } catch (err) {
      notify("Failed to export profiles: " + err, "error");
    }
  };

  const handleImportProfiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const returnFocus = e.currentTarget;
    const file = e.target.files?.[0];
    if (!file) return;

    e.target.value = "";
    const original = useSettingsStore.getState();
    void (async () => {
      try {
        if (file.size > 1024 * 1024) throw Error(profileText.large);
        const incoming = profileList(JSON.parse(await file.text()));
        // Dismissal never requests an overwrite. Only an explicit review can reach the second prompt.
        let review = false;
        const merge = await confirm({
          title: profileText.title,
          returnFocus,
          detail: profileMessage("hint", { count: incoming.length }),
          confirmLabel: profileText.merge,
          alternate: { label: profileText.review, select: () => { review = true; } },
        });
        if (!merge && !review) return;
        const {skipped,...plan} = importProfiles(original.profiles,incoming,merge,original.activeProfileId,managedProfileId(original));
        const changed = plan.activeProfileId !== original.activeProfileId || plan.serverBaseUrl !== original.serverBaseUrl;
        if (!merge && !await confirm({returnFocus, title: profileText.overwriteTitle, detail: profileMessage("overwriteHint", { address: plan.serverBaseUrl }), confirmLabel: profileText.overwrite,danger:true})) return;
        const now = useSettingsStore.getState();
        if (original.profiles !== now.profiles || original.activeProfileId !== now.activeProfileId ||
            managedProfileId(original) !== managedProfileId(now) || original.serverBaseUrl !== now.serverBaseUrl ||
            original.mockMode !== now.mockMode) throw Error(profileText.changed);
        useSettingsStore.setState({...plan,...(changed && {connectionStatus:"disconnected" as const,errorMessage:""})});
        if (changed) queryClient.clear();
        setEditingProfileId(null);
        setIsAddingNew(false);
        notify(skipped ? profileMessage("skipped", { count: skipped }) : profileText.done,"success");
      } catch (error) {
        notify(error instanceof SyntaxError ? profileText.invalid : (error as Error).message,"error");
      }
    })();
  };

  const preferences = (
    <section className="yomi-settings" data-index={indexOpen || undefined}
      onKeyDown={event => {
        if (!event.defaultPrevented && event.key === "Escape" && indexOpen) { event.preventDefault(); showIndex(false); heading.current?.focus(); return; }
        if (event.defaultPrevented || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
        if (event.key === "/" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k")) {
          event.preventDefault(); openIndex(true);
        }
      }}>
      <aside className="prefs-side">
        <header><img src={`identity/logo-${palette}.webp`} alt="" /><h1>{t("settings")}</h1>
          <button type="button" className="prefs-mobile yomi-icon-button" aria-label={t("close")} onClick={close}><X /></button>
        </header>
        {profiles.length > 1 && <div className="room-profile"><ProfileSwitcher /></div>}
        <SettingsSearch inputRef={search} onSelect={openSetting} />
        <nav className="yomi-settings-tabs" aria-label={t("settings")}>
          {SETTINGS_TABS.map(tab => {
            const Icon = icons[tab];
            return <div key={tab}>
              {groups[tab] && <div className="prefs-caption">{t(groups[tab]!)}</div>}
              <button type="button" id={"settings-tab-" + tab} aria-current={activeTab === tab ? "page" : undefined}
                onClick={() => openSetting({ section: tab, label: t(SETTINGS_TAB_TRANSLATIONS[tab]) })}>
                <Icon aria-hidden="true" />{t(SETTINGS_TAB_TRANSLATIONS[tab])}
              </button>
            </div>;
          })}
        </nav>
        <div className="prefs-platform">{isTauri() ? <Monitor /> : <Globe />} Yomikura · {isTauri() ? "Desktop" : "Web"}</div>
      </aside>
      <header className="prefs-head">
        <button className="prefs-mobile yomi-icon-button" aria-label={t("settings")} onClick={() => openIndex(false)}><ArrowLeft /></button>
        <h2 ref={heading} tabIndex={-1}>{t(SETTINGS_TAB_TRANSLATIONS[activeTab])}</h2>
        {["reader","library","offline","advanced","backup","privacy"].includes(activeTab) &&
          <SettingsIndex key={activeTab} content={content} section={activeTab}/>}
        <button className="prefs-mobile yomi-icon-button" aria-label={t("prefs_find")} onClick={() => openIndex(true)}><Search /></button>
        <button type="button" className="yomi-icon-button" aria-label={t("close")} onClick={close}><X aria-hidden="true" /></button>
      </header>
      <div ref={content} className="yomi-settings-content">
        <SettingsActivitySlot onKeyDown={modal.onKeyDown} />
        {activeTab === "connection" && <div className="mb-4"><SettingsStatusPanel connectionStatus={connectionStatus} mockMode={mockMode} /></div>}
        <div className="space-y-6">
          {activeTab === "connection" && (
            <div className="space-y-6">
              {/* Profiles List Card */}
              <div className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel">
                <h2 className="text-lg font-semibold text-white flex items-center gap-2">
                  <Server className="h-5 w-5 text-yomi-jade" />
                  {t("server_profiles")}
                </h2>
                <p className="mt-2 text-sm text-slate-400">
                  {profileText.intro}
                </p>

                {/* Profiles stack */}
                <div className="mt-6 space-y-3">
                  {profiles.map((p) => {
                    const isActive = p.id === activeProfileId;
                    return (
                      <div
                        key={p.id}
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border transition ${
                          isActive
                            ? "border-yomi-jade/30 bg-yomi-jade/5"
                            : "border-white/5 bg-ink-950/30 hover:border-white/10"
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className={`mt-0.5 rounded-lg p-2 ${isActive ? "bg-yomi-jade/10 text-yomi-jade" : "bg-white/5 text-slate-500"}`}>
                            <Server className="h-4 w-4" />
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span className="font-semibold text-sm text-slate-200 truncate">{p.name}</span>
                            <span className="mt-0.5 truncate text-xs text-slate-400">{p.url}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 sm:justify-end">
                          {isActive ? (
                            <span className="rounded bg-yomi-jade/10 border border-yomi-jade/20 px-2 py-0.5 text-xs font-bold text-yomi-jade uppercase tracking-wider">
                              {profileText.active}
                            </span>
                          ) : (
                            <button
                              onClick={() => handleSelectProfile(p.id)}
                              className="rounded bg-white/5 border border-white/5 px-2.5 py-1 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white transition"
                            >
                              {profileText.switchTo}
                            </button>
                          )}
                          <button
                            onClick={() => startEditProfile(p)}
                            className="p-1.5 rounded hover:bg-white/5 text-slate-400 hover:text-slate-200 transition"
                            aria-label={profileMessage("editNamed", { name: p.name })} data-tooltip={profileText.edit}
                          >
                            <Edit2 className="h-4 w-4" />
                          </button>
                          <button
                            onClick={async () => {
                              if (await confirm({ title: profileText.removeTitle, detail: profileMessage("removeHint", { name: p.name }), confirmLabel: profileText.remove, danger: true }) && useSettingsStore.getState().profiles.includes(p)) deleteProfile(p.id);
                            }}
                            disabled={profiles.length <= 1 || p.id === managedLibraryProfileId}
                            className="p-1.5 rounded hover:bg-red-500/10 text-slate-400 hover:text-red-400 transition disabled:opacity-30 disabled:pointer-events-none"
                            data-tooltip={profileText.remove}
                            aria-label={profileMessage("removeNamed", { name: p.name })}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {!editingProfileId && !isAddingNew && (
                  <button
                    onClick={() => {
                      setIsAddingNew(true);
                      setProfileNameInput("");
                      setProfileUrlInput("");
                      setEditingProfileId(null);
                    }}
                    className="mt-4 flex items-center justify-center gap-1.5 rounded-lg border border-white/10 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-white/5 transition"
                  >
                    <Plus className="h-3.5 w-3.5" /> {profileText.add}
                  </button>
                )}
              </div>

              {/* Add / Edit Profile Form Card */}
              {(editingProfileId || isAddingNew) && (
                <div className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel">
                  <h2 className="text-base font-semibold text-white flex items-center gap-2">
                    {editingProfileId ? <Edit2 className="h-4 w-4 text-yomi-jade" /> : <Plus className="h-4 w-4 text-yomi-jade" />}
                    {editingProfileId ? profileText.edit : profileText.add}
                  </h2>
                  <form onSubmit={editingProfileId ? handleSaveProfileEdit : handleAddNewProfile} className="mt-4 space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block pb-1.5 text-xs font-semibold text-slate-400 uppercase tracking-wider" htmlFor="profile-name">
                          {profileText.name}
                        </label>
                        <input
                          id="profile-name"
                          type="text"
                          required
                          placeholder={profileText.home}
                          value={profileNameInput}
                          onChange={(e) => setProfileNameInput(e.target.value)}
                          className="w-full rounded bg-ink-950 border border-white/10 px-3 py-2 text-xs text-slate-300 outline-none focus:border-yomi-jade/50 transition-colors"
                        />
                      </div>
                      <div>
                        <label className="block pb-1.5 text-xs font-semibold text-slate-400 uppercase tracking-wider" htmlFor="profile-url">
                          {profileText.url}
                        </label>
                        <input
                          id="profile-url"
                          type="url"
                          required
                          placeholder={t("setup_address_placeholder")}
                          value={profileUrlInput}
                          readOnly={!!editingProfileId && editingProfileId === managedLibraryProfileId}
                          onChange={(e) => setProfileUrlInput(e.target.value)}
                          className="w-full rounded bg-ink-950 border border-white/10 px-3 py-2 text-xs text-slate-300 outline-none focus:border-yomi-jade/50 transition-colors"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2 border-t border-white/5 pt-4">
                      <button
                        type="button"
                        onClick={cancelProfileEdit}
                        className="rounded-lg border border-white/10 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-white/5 transition"
                      >
                        {t("cancel")}
                      </button>
                      <button
                        type="submit"
                        className="rounded-lg bg-yomi-jade px-4 py-2 text-xs font-semibold text-ink-950 hover:bg-yomi-jade/90 transition"
                      >
                        {profileText.save}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Connection Status & Test Card for Active Profile */}
              <div className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel">
                <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                  <Activity className="h-4.5 w-4.5 text-yomi-jade animate-pulse" />
                  {t("test_connection_for", { profile: activeProfile?.name ?? "" })}
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  {profileText.test}
                </p>

                <div className="mt-4 flex flex-col gap-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center justify-between">
                    <span className="text-xs font-medium text-slate-300 break-all">{activeProfile?.url}</span>
                    <button
                      id="connection-test"
                      onClick={async (e) => {
                        e.preventDefault();
                        if (useSettingsStore.getState().connectionStatus !== "testing") await testConnection();
                      }}
                      className="flex h-9 items-center justify-center gap-1.5 rounded-lg bg-yomi-jade px-4 text-xs font-semibold text-ink-950 hover:bg-yomi-jade/90 transition aria-disabled:opacity-70 shrink-0"
                      aria-disabled={connectionStatus === "testing"}
                    >
                      {connectionStatus === "testing" ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>{t("testing_connection")}</span>
                        </>
                      ) : (
                        <>
                          <Activity className="h-3.5 w-3.5" />
                          <span>{t("test_connection")}</span>
                        </>
                      )}
                    </button>
                  </div>

                  {activeProfile && !mockMode && activeProfile.id !== managedLibraryProfileId && <div className="flex flex-wrap items-center gap-3 text-sm">
                    <label>{sharedLabels.connectionTimeout}
                      <select className="yomi-field ml-2" id="connection-timeout" value={activeProfile.probeSeconds ?? 5}
                        onChange={event => {
                          const probeSeconds = Number(event.target.value);
                          useSettingsStore.setState(state => ({profiles:state.profiles.map(p => p.id === activeProfileId ? {...p,probeSeconds} : p)}));
                        }}>
                        {[5,10,20,30].map(seconds => <option key={seconds} value={seconds}>{profileMessage("seconds", { count: seconds })}</option>)}
                      </select>
                    </label>
                    <label className="flex items-center gap-2"><input type="checkbox" id="connection-retry" checked={activeProfile.retryProbe === true}
                      onChange={event => {
                        const retryProbe = event.target.checked;
                        useSettingsStore.setState(state => ({profiles:state.profiles.map(p => p.id === activeProfileId ? {...p,retryProbe} : p)}));
                      }} />{sharedLabels.connectionRetry}</label>
                  </div>}

                  {connectionStatus === "error" && !mockMode && !isTauri() && showBrowserAddressHint(window.location.protocol,serverBaseUrl) && (
                    <p role="status" className="mt-2 text-sm text-slate-300">{t("connection_https_hint")}</p>
                  )}

                  {connectionStatus === "error" && errorMessage && errorMessage !== unsupportedLogin && (
                    <div className="mt-2 flex items-start gap-3 rounded-md border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-400">
                      <ServerCrash className="mt-0.5 h-4.5 w-4.5 shrink-0" />
                      <div>
                        <p className="font-semibold text-red-300">{t("connection_failed")}</p>
                        <p lang="en" className="mt-1">{errorMessage}</p>
                      </div>
                    </div>
                  )}
                  {connectionStatus === "error" && <Suspense fallback={null}><SupportReport stage="connection" /></Suspense>}

                  {connectionStatus === "connected" && (
                    <div className="mt-2 flex items-start gap-3 rounded-md border border-yomi-jade/20 bg-yomi-jade/10 p-3 text-xs text-yomi-jade">
                      <CheckCircle2 className="mt-0.5 h-4.5 w-4.5 shrink-0" />
                      <div>
                        <p className="font-semibold text-yomi-jade">{t("connection_success")}</p>
                        <p className="mt-1 opacity-90">{t("connection_available")}</p>
                      </div>
                    </div>
                  )}
                </div>
                {!mockMode && graphqlEndpoint && activeProfileId !== managedLibraryProfileId &&
                  <Suspense fallback={null}><DesktopSignIn key={activeProfileId + serverBaseUrl} profileId={activeProfileId} address={serverBaseUrl} /></Suspense>}
              </div>

              <Suspense fallback={null}><LibraryIdentityPanel key={serverBaseUrl} /></Suspense>
              {/* Portability: Backup Server Profiles */}
              <div className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel">
                <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                  <Download className="h-4.5 w-4.5 text-yomi-jade" />
                  {profileText.transfer}
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  {profileText.transferHint}
                </p>
                <div className="mt-4 flex flex-col sm:flex-row gap-3">
                  <button
                    onClick={handleExportProfiles}
                    className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-yomi-jade px-4 py-2.5 text-xs font-semibold text-ink-950 hover:bg-yomi-jade/90 transition"
                  >
                    <Download className="h-4 w-4" />
                    {profileText.exportFile}
                  </button>
                  <label className="focus-within:outline focus-within:outline-2 focus-within:outline-offset-4 flex-1 flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer transition">
                    <Upload className="h-4 w-4" />
                    {profileText.importFile}
                    <input
                      type="file"
                      accept=".json"
                      onChange={handleImportProfiles}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {activeTab === "appearance" && <AppearanceSettingsPanel copy={sharedLabels} />}

          {activeTab === "reader" && <ReaderSettingsPanel />}
          {activeTab === "library" && <Suspense fallback={<p role="status">{t("wait_settings")}</p>}><LibrarySettingsPanel /></Suspense>}
          {activeTab === "statistics" && (
            <Suspense fallback={<p role="status">Opening statistics…</p>}>
              <ReadingInsights embedded />
            </Suspense>
          )}
          {activeTab === "privacy" && <PrivacySettingsPanel />}
          {activeTab === "browse" && <BrowseSettingsPanel />}

          {activeTab === "backup" && (
            <Suspense fallback={<p role="status">{t("backups")}…</p>}>
            <BackupSettingsPanel
              key={JSON.stringify([serverBaseUrl,activeProfileId,auth,storageOwner?.libraryId])}
              backupMessage={backupMessage}
              creatingBackup={creatingBackup}
              restoringBackup={restoringBackup}
              createBackup={scope=>createBackup({scope,owner:backupOwner(),expectedMarker:storageOwner?.libraryId})}
              handleFileChange={handleFileChange}
              exportLibraryCsv={() => void exportLibraryCsv()}
              restoreSavedBackup={requestBackupRestore}
            />
            </Suspense>
          )}

          {activeTab === "offline" && (
            <><StorageLocations chapters={cachedChapters} /><DownloadSettingsPanel /><Suspense fallback={<p role="status">{t("wait_settings")}</p>}><OfflineSettingsPanel
              cachedChapters={cachedChapters}
              pendingJobs={Object.keys(activeDownloads).length}
              storageUsage={storageUsage}
              storageQuota={storageQuota}
              clearAll={async () => { if (!storageOwner || !isCurrentProgressBackend(storageOwner) || useSettingsStore.getState().activeProfileId!==activeProfileId) { notify("Library changed. Review storage again.", "error"); return; } await clearAll(storageOwner).catch((error) => { notify(error instanceof Error ? error.message : "Saved chapters could not be cleared.", "error"); }); }}
              deleteChapter={async chapter=>{
                if (!storageOwner) return;
                try {
                  const { deleteCachedChapter } = await import("../api/suwayomi/offlineCache");
                  await deleteCachedChapter(storageOwner.serverBaseUrl,chapter.id,storageOwner.isDemo,storageOwner.libraryId??"",{
                    expected:chapter, check:()=>{
                      if (!isCurrentProgressBackend(storageOwner) || useSettingsStore.getState().activeProfileId!==activeProfileId)
                        throw Error("Library changed. Review storage again.");
                    },
                  });
                  await useDownloadStore.getState().loadCachedChapters();
                } catch(error){notify(error instanceof Error ? error.message : "Saved chapter could not be removed.","error");}
              }}
              confirm={confirm}
              />{!mockMode &&
                <EarlierLibraryData key={JSON.stringify([serverBaseUrl,activeProfileId,auth,libraryId])} serverBaseUrl={serverBaseUrl} />
              }</Suspense></>
          )}

          {activeTab === "advanced" && <AdvancedSettingsPanel />}

          {activeTab === "about" && <Suspense fallback={<p role="status">{t("wait_settings")}</p>}><AboutSettingsPanel /></Suspense>}
          {restoreDraft && <Suspense fallback={<p role="status">{t("opening_restore_options")}</p>}>
            <RestoreBackupDialog server={restoreDraft.server} fileName={restoreDraft.file.name} onSelect={selectRestoreSections} />
          </Suspense>}
        </div>

      </div>
    </section>
  );
  return <div className="yomi-settings-backdrop" data-direct={!windowed || undefined} onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div {...modal} className="yomi-settings-window" role="dialog" aria-modal="true" aria-label={t("settings")}>{preferences}</div>
  </div>;
}

export default SettingsPage;

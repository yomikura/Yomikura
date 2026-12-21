import { HardDrive, Sliders, Wrench } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ExtensionHealthPanel } from "../ExtensionHealthPanel";
import { useFeedback } from "../ui/FeedbackProvider";
import { useTranslation } from "../../hooks/useTranslation";
import { isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { usePreferenceCopy } from "../../locales/preferences/usePreferenceCopy";
import { commitReset, ResetError, runSettingsReset } from "./settingsReset";
import { OpdsPanel } from "./OpdsPanel";
import { TrackerSettingsPanel } from "./TrackerSettingsPanel";
import { ImageMaintenancePanel } from "./ImageMaintenancePanel";
const PortableStoragePanel = lazy(() => import("./PortableStoragePanel"));
const StartupAttempts = lazy(() => import("./StartupAttempts"));
const LocalImportSection = lazy(() => import("../library/LocalImportSection"));

const card = "rounded-2xl border border-white/10 bg-ink-900 p-6";
const heading = "flex items-center gap-2 text-lg font-semibold text-white";

function Switch({ checked, label, onChange }: { checked: boolean; label: string; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={onChange}
      className="demo-switch inline-grid h-11 w-11 shrink-0 place-items-center"
    >
      <span aria-hidden="true" className="yomi-incognito-track" />
    </button>
  );
}

const ExternalSyncPanel=lazy(()=>import("./ExternalSyncPanel"));
const DuplicateScanner = lazy(() => import("../library/DuplicateScanner").then(module => ({ default: module.DuplicateScanner })));
const MigrationRecovery=lazy(()=>import("../source/MigrationRecovery"));
export function AdvancedSettingsPanel() {
  const [syncOpen,setSyncOpen]=useState(false);
  const { t } = useTranslation();
  const copy = usePreferenceCopy();
  const { confirm, notify } = useFeedback();
  const { mockMode, setMockMode, serverDataPath } = useSettingsStore();
  const navigate = useNavigate();
  const [resetting, setResetting] = useState(false);
  const [problem, setProblem] = useState<ResetError["key"]>();

  const openStorage = async () => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("open_logs_folder", { dataPath: serverDataPath });
    } catch {
      notify(copy.folderUnavailable, "error");
    }
  };

  const reviewReset = async (returnFocus: HTMLButtonElement, all: boolean) => {
    if (resetting) return;
    const original = useSettingsStore.getState();
    const options = { danger: true, returnFocus };
    if (all) {
      if (!await confirm({ ...options, title: copy.resetQuestion, detail: copy.resetDetail, confirmLabel: t("welcome_continue") })) return;
      if (!await confirm({ ...options, title: copy.resetFinal, detail: copy.resetFinalDetail, confirmLabel: copy.resetAll })) return;
    } else if (!await confirm({ ...options, title: copy.setupQuestion, detail: copy.setupDetail, confirmLabel: copy.setupConfirm })) return;
    setProblem(undefined);
    setResetting(true);
    try {
      await runSettingsReset(original, async () => {
        if (isTauri()) {
          const { invoke } = await import("@tauri-apps/api/core");
          await invoke("stop_backend");
        }
      }, () => commitReset(all));
      navigate(isTauri() ? "/library" : "/setup", { replace: true });
    } catch (error) {
      const key = error instanceof ResetError ? error.key : "resetUnknown";
      if (returnFocus.isConnected) setProblem(key);
      else notify(copy[key], "error");
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      <Suspense fallback={<p role="status">{t("wait_library")}</p>}><LocalImportSection /></Suspense>
      <ImageMaintenancePanel />

      <section className={card} aria-labelledby="integrations-title">
        <h2 id="integrations-title" className={heading}><Sliders className="h-5 w-5 text-yomi-jade" />{copy.integrations}</h2>
        <div className="mt-6 space-y-6">
          <details onToggle={e=>setSyncOpen(e.currentTarget.open)}>
            <summary id="advanced-sync" className="cursor-pointer font-semibold">SyncYomi · KOReader</summary>
            {syncOpen && <Suspense fallback={<p role="status">{t("wait_settings")}</p>}><ExternalSyncPanel/></Suspense>}
          </details>
          <div><h3 className="mb-3 text-sm font-semibold text-slate-200" id="advanced-opds" tabIndex={-1}>{copy.opds}</h3><OpdsPanel labels={copy} /></div>
          <div className="border-t border-white/10 pt-6"><h3 className="mb-3 text-sm font-semibold text-slate-200" id="advanced-trackers" tabIndex={-1}>{t("tracker_settings")}</h3><TrackerSettingsPanel /></div>
          <div className="border-t border-white/10 pt-6"><h3 className="mb-3 text-sm font-semibold text-slate-200" id="advanced-health" tabIndex={-1}>{t("extension_health")}</h3><ExtensionHealthPanel /></div>
        </div>
      </section>

      <section className={card} aria-labelledby="maintenance-title">
        <h2 id="maintenance-title" tabIndex={-1} className={heading}><HardDrive className="h-5 w-5 text-yomi-jade" />{copy.maintenance}</h2>
        <div className="mt-6 space-y-6">
          {isTauri() && serverDataPath && <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-200">{copy.dataFolder}</h3>
            <button type="button" onClick={() => void openStorage()} className="yomi-button yomi-button-secondary">{copy.folderOpen}</button>
          </div>}
          {isTauri() && serverDataPath && <Suspense fallback={null}><StartupAttempts dataPath={serverDataPath} /></Suspense>}
          {isTauri() && <Suspense fallback={null}><PortableStoragePanel /></Suspense>}
          <div className="border-t border-white/10 pt-6"><Suspense fallback={null}><MigrationRecovery/></Suspense>
            <Suspense fallback={<p role="status">{t("wait_library")}</p>}><DuplicateScanner /></Suspense></div>
        </div>
      </section>

      <section className={card} aria-labelledby="developer-title">
        <h2 id="developer-title" tabIndex={-1} className={heading}><Wrench className="h-5 w-5 text-yomi-jade" />{copy.setupRecovery}</h2>
        <div className="mt-6 space-y-6">
          <div className="flex items-start justify-between gap-5"><div><h3 className="text-sm font-semibold text-slate-200">{t("shell_demo")}</h3><p className="mt-1 max-w-lg text-xs leading-5 text-slate-400">{t("shell_demo_help")}</p></div><Switch checked={mockMode} label={t("shell_demo")} onChange={() => setMockMode(!mockMode)} /></div>
          <div className="flex flex-wrap gap-3 border-t border-white/10 pt-6">
            {problem && <p role="alert" className="w-full text-sm">{copy[problem]}</p>}
            <button type="button" aria-disabled={resetting} id="setup-again" onClick={event => void reviewReset(event.currentTarget, false)} className="yomi-button yomi-button-secondary">{copy.setupAgain}</button>
            <button type="button" aria-disabled={resetting} id="reset-settings" onClick={event => void reviewReset(event.currentTarget, true)} className="yomi-button yomi-button-secondary text-red-200">{copy.resetAll}</button>
            {resetting && <p role="status" className="w-full text-sm">{copy.resetting}</p>}
          </div>
        </div>
      </section>
    </div>
  );
}

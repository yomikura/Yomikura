import { useAboutCopy } from "../../locales/about/useAboutCopy";
import { useTranslation } from "../../hooks/useTranslation";
import { Bug, CircleHelp, FlaskConical, ShieldCheck } from "lucide-react";
import { lazy, Suspense } from "react";
import { isTauri } from "../../stores/useSettingsStore";
import { APP_RELEASE_CHANNEL, APP_VERSION } from "../../utils/appVersion";
import { SuwayomiServerUpdaterRow, TauriUpdaterRow } from "./UpdatePanels";
import { BrandLogo } from "../Brand";

const SupportReport = lazy(() => import("./SupportReport"));
const projectUrl = "https://github.com/Yumekaz/Yomikura/";
const helpLinks = [
  [FlaskConical, "beta", "issues/new?template=beta_feedback.yml"],
  [Bug, "bug", "issues/new?template=bug_report.yml"],
  [CircleHelp, "troubleshoot", "blob/main/docs/TROUBLESHOOTING.md"],
  [ShieldCheck, "privacy", "blob/main/PRIVACY.md"],
] as const;

export default function AboutSettingsPanel() {
  const { copy } = useAboutCopy();
  const { t } = useTranslation();
  const desktop = isTauri();

  return (
    <div className="space-y-6">
      <div className="rounded-md border border-white/10 bg-ink-900 p-6 shadow-panel">
        <div className="flex flex-col items-center text-center pb-6 border-b border-white/5">
          <div className="h-16 w-16"><BrandLogo /></div>
          <h2 className="yomi-about-wordmark mt-4 text-white">Yomikura</h2>
          <p className="text-xs font-semibold text-yomi-jade uppercase tracking-wider mt-1">{copy.version} <bdi>{APP_VERSION}</bdi></p>
          <p className="mt-2 text-xs text-slate-400">{copy[APP_RELEASE_CHANNEL]} · {desktop ? copy.desktop : copy.web}</p>
          <p className="mt-3 text-sm text-slate-400 max-w-md">{copy.intro}</p>
        </div>

        <div className="mt-6 space-y-6">
          {desktop ? <TauriUpdaterRow /> : <p className="text-xs text-slate-400">{copy.webUpdate}</p>}
          <SuwayomiServerUpdaterRow />

          <nav className="grid gap-3 sm:grid-cols-2" aria-label={copy.help}>
            {helpLinks.map(([Icon, label, path]) => <a key={path} className="yomi-button yomi-button-secondary justify-center" href={projectUrl + path} target="_blank" rel="noreferrer">
              <Icon aria-hidden="true"/>{label === "privacy" ? t("privacy") : copy[label]}
            </a>)}
          </nav>
          <Suspense fallback={null}><SupportReport /></Suspense>

          <div className="space-y-2 border-t border-white/10 pt-4 text-xs leading-relaxed text-slate-400">
            <h3 className="font-semibold text-slate-300">{copy.legal}</h3>
            <p>{copy.independent} {desktop ? copy.own : copy.host}</p>
            <details>
              <summary className="cursor-pointer py-2 text-yomi-jade">{copy.credits}</summary>
              <p>Mihon · Tachiyomi</p>
              <p>{copy.built} · Zustand, React Query, Vite, Tauri</p>
              <p>{copy.fonts}</p>
              <a href={projectUrl + "blob/main/THIRD_PARTY_NOTICES.md"} target="_blank" rel="noreferrer" className="text-yomi-jade underline">{copy.notices}</a>
            </details>
          </div>
        </div>
      </div>
    </div>
  );
}

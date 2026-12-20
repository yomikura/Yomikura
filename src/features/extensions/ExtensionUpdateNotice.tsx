import { useTranslation } from "../../hooks/useTranslation";
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Puzzle, X } from "lucide-react";
import { useExtensionUpdates } from "./useExtensionUpdates";

export function ExtensionUpdatesBadge() {
  const { t, language } = useTranslation();
  const { outdated, canCheck } = useExtensionUpdates();
  if (!canCheck || !outdated.length) return null;
  return <span key={outdated.length} className="yomi-chip ms-auto tabular-nums extension-count"
    aria-label={t("ext_notice") + " · " + outdated.length.toLocaleString(language)}>{outdated.length.toLocaleString(language)}</span>;
}

export function ExtensionUpdateNotice() {
  const { t, language } = useTranslation();
  const { outdated, canCheck, backendKey } = useExtensionUpdates();
  const { pathname } = useLocation();
  const [dismissed, setDismissed] = useState("");
  const updateKey = JSON.stringify([backendKey, outdated.map((extension) => `${extension.pkgName}:${extension.versionName}`).sort()]);
  if (!canCheck || !outdated.length || dismissed === updateKey || pathname.startsWith("/reader/") || pathname.startsWith("/extensions") || pathname.startsWith("/browse/extension")) return null;
  // Extension names may be hidden by the catalog’s content filter.
  return <div role="status" aria-label={t("ext_notice")} className="yomi-commandbar my-3 flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
    <Puzzle aria-hidden="true" className="h-4 w-4 shrink-0 text-[rgb(var(--yomi-signature))]" />
    <p className="min-w-0 flex-1 font-semibold text-slate-100">
      {language === "en" && outdated.length === 1 ? "1 source extension update is available" : t("ext_noticeCount", { count: outdated.length })}
    </p>
    <Link to="/extensions?view=updates" className="yomi-button yomi-button-secondary text-xs">{t("ext_review")}</Link>
    <button type="button" onClick={() => setDismissed(updateKey)} className="yomi-utility-button shrink-0" aria-label={t("ext_dismiss")}><X aria-hidden="true" className="h-4 w-4" /></button>
  </div>;
}

import { useIdentityCopy } from "../../locales/identity/useIdentityCopy";
import { lazy, Suspense, useState } from "react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { reviewLibrarySeparation } from "../../api/suwayomi/separateLibrarySession";
import { rememberedLibrary } from "../../api/suwayomi/librarySession";
import { progressBackend } from "../../api/suwayomi/backendIdentity";
import { prepareLocalProgress } from "../../api/suwayomi/prepareLocalProgress";
import { useFeedback } from "../ui/FeedbackProvider";
import { pendingRemoteLibraryMove, retiredRemoteLibrary } from "../../api/suwayomi/remoteLibraryLocations";
import { normalizeCacheServerUrl } from "../../api/suwayomi/offlineCache";

const RemoteLibraryRelink = lazy(() => import("./RemoteLibraryRelink"));

export default function LibraryIdentityPanel() {
  const { mockMode, serverBaseUrl, connectionStatus } = useSettingsStore();
  const { confirm } = useFeedback();
  const { copy, language } = useIdentityCopy();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState("");
  if (mockMode) return null;
  const disabled = busy || connectionStatus !== "connected";
  const address = normalizeCacheServerUrl(serverBaseUrl);
  const move = pendingRemoteLibraryMove(address);
  const retired = connectionStatus === "connected" && retiredRemoteLibrary(address, rememberedLibrary(address)?.marker);

  const prepare = async () => {
    if (disabled || move || retired) return;
    setBusy(true); setError(""); setSummary("");
    try {
      const { prepared, needsReview } = await prepareLocalProgress(progressBackend(serverBaseUrl));
      setSummary(prepared || needsReview
        ? [copy.matched + " · " + prepared.toLocaleString(language),
          needsReview && copy.review + " · " + needsReview.toLocaleString(language)].filter(Boolean).join(" · ")
        : copy.none);
    } catch {
      setError(copy.failed);
    } finally { setBusy(false); }
  };
  const separate = async () => {
    if (disabled || move) return;
    setError(""); setSummary("");
    try {
      const commit = reviewLibrarySeparation(address);
      if (!await confirm({
        title: copy.question,
        detail: "\u2066" + address + "\u2069\n" + copy.detail,
        confirmLabel: copy.confirm,
      })) return;
      setBusy(true);
      await commit();
    } catch {
      setError(copy.unconfirmed);
    }
    finally { setBusy(false); }
  };
  return <section className="yomi-content-surface p-5">
    <h3 className="font-semibold">{copy.title}</h3>
    <p className="my-3 text-sm text-slate-400">{copy.hint}</p>
    <button type="button" disabled={connectionStatus !== "connected" || !!move} aria-disabled={disabled || !!move} className="yomi-button yomi-button-secondary" onClick={() => void separate()}>{copy.separate}</button>
    {(connectionStatus === "connected" || move) && <Suspense fallback={null}>
      <RemoteLibraryRelink address={address} disabled={disabled} move={move} retired={retired} setBusy={setBusy} />
    </Suspense>}
    <div className="mt-5 border-t border-white/10 pt-4">
      <h4 className="text-sm font-semibold">{copy.local}</h4>
      <p className="my-3 text-sm text-slate-400">{copy.explain}</p>
      <button type="button" disabled={connectionStatus !== "connected" || !!move || retired} aria-disabled={disabled || !!move || retired} className="yomi-button yomi-button-secondary" onClick={() => void prepare()}>{copy.prepare}</button>
      {summary && <p className="mt-3 text-sm" role="status">{summary}</p>}
    </div>
    {error && <p className="mt-3 text-sm" role="alert">{error}</p>}
  </section>;
}

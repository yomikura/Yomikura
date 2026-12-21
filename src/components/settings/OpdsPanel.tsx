import type { PreferenceCopy } from "../../locales/preferences/usePreferenceCopy";
import { useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { validateServerBaseUrl } from "../../config/server";

export function OpdsPanel({ labels }: { labels: PreferenceCopy }) {
  const [copy, setCopy] = useState<{ url: string; ok: boolean }>();
  const server = validateServerBaseUrl(useSettingsStore((state) => state.serverBaseUrl));

  const demo = useSettingsStore(state => state.mockMode);
  if (demo || !server.valid) {
    return <p className="text-xs text-slate-400">{labels.opdsConnect}</p>;
  }
  const opdsUrl = `${server.normalizedUrl.replace(/\/+$/, "")}/api/opds/v1.2`;

  return (
    <div className="space-y-3 rounded-xl border border-white/5 bg-ink-950/30 p-4">
      <p className="text-xs text-slate-400">
        {labels.opdsHint}
      </p>
      <input aria-labelledby="advanced-opds" type="text" dir="ltr" readOnly value={opdsUrl}
        onFocus={event => event.currentTarget.select()} className="yomi-field w-full font-mono text-sm" />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={async () => {
            try { await navigator.clipboard.writeText(opdsUrl); setCopy({ url: opdsUrl, ok: true }); }
            catch { setCopy({ url: opdsUrl, ok: false }); }
          }}
          className="yomi-button yomi-button-secondary"
        >
          <Copy className="h-3.5 w-3.5" />
          {labels.opdsCopy}
        </button>
        <a
          href={opdsUrl}
          target="_blank"
          rel="noreferrer"
          className="yomi-button yomi-button-secondary"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          {labels.opdsOpen}
        </a>
      </div>
      {copy?.url === opdsUrl && <p role="status" className="text-sm text-slate-300">{copy.ok ? labels.opdsCopied : labels.opdsDenied}</p>}
    </div>
  );
}

import type english from "../../locales/privacy/privacy-en";
import { useTranslation } from "../../hooks/useTranslation";
import { PrivacyToggle } from "./PrivacyToggle";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "../../stores/useSettingsStore";
type Preferences = { protectContent: boolean; closeToTray: boolean; requireUnlock: boolean };
export type DesktopStatus = { preferences: Preferences; canProtectContent: boolean; canCloseToTray: boolean; canAppLock: boolean; locked: boolean; warning?: string };
export function DesktopSettingsPanel({ copy, title }: { copy: typeof english; title: string }) {
  const { t } = useTranslation();
  const desktop = isTauri(), client = useQueryClient();
  const query = useQuery({ queryKey: ["desktop-preferences"], enabled: desktop, retry: false, queryFn: async () => { const result = await invoke<DesktopStatus>("get_desktop_preferences"); if (!result?.preferences) throw new Error("Desktop preferences are unavailable."); return result; } });
  const save = useMutation({ mutationFn: async (preferences: Preferences) => { const result = await invoke<DesktopStatus>("set_desktop_preferences", { preferences }); if (result?.preferences.protectContent !== preferences.protectContent || result.preferences.closeToTray !== preferences.closeToTray || result.preferences.requireUnlock !== preferences.requireUnlock) throw new Error(copy.windowUnconfirmed); return result; }, onSuccess: (result) => client.setQueryData(["desktop-preferences"], result) });
  if (!desktop) return null;
  return <section className="yomi-reader-preferences" aria-labelledby="desktop-window-title">
    <h2 id="desktop-window-title" tabIndex={-1}>{title}</h2>
    {query.isPending ? <p role="status">{copy.windowLoading}</p> : query.isError || !query.data
      ? <p role="alert">{copy.windowError} <button className="yomi-text-link" onClick={() => void query.refetch()}>{t("retry")}</button></p>
      : <>
        {query.data.canAppLock && <PrivacyToggle id="desktop-lock" label={copy.lockWindow} hint={copy.lockHint}
          checked={query.data.preferences.requireUnlock} disabled={save.isPending}
          onChange={requireUnlock => save.mutate({ ...query.data!.preferences, requireUnlock })} />}
        {query.data.canProtectContent && <PrivacyToggle id="desktop-protect" label={copy.protect} hint={copy.protectHint}
          checked={query.data.preferences.protectContent} disabled={save.isPending}
          onChange={protectContent => save.mutate({ ...query.data!.preferences, protectContent })} />}
        {query.data.canCloseToTray && <PrivacyToggle id="desktop-tray" label={copy.tray} hint={copy.trayHint}
          checked={query.data.preferences.closeToTray} disabled={save.isPending}
          onChange={closeToTray => save.mutate({ ...query.data!.preferences, closeToTray })} />}
        {query.data.warning && <p role="alert" className="mt-4 text-xs">{query.data.warning}</p>}
      </>}
    {save.isError && <p role="alert" className="mt-4 text-xs">{save.error instanceof Error ? save.error.message : String(save.error)}</p>}
    {save.isPending && <p role="status" className="mt-4 text-xs">{copy.windowSaving}</p>}
  </section>;
}

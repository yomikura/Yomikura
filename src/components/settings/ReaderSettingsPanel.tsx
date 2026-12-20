import {usePreferenceCopy,interpolate} from "../../locales/preferences/usePreferenceCopy";
import { readerActionLabels, readerKeyName } from "../../features/reader/readerKeyLabels";
import { canSaveBrowserChapters } from "../../stores/useDownloadStore";
import { SettingsLink } from "../SettingsLink";
import { ThemedSelect } from "../ui/ThemedSelect";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { BookOpen, Palette, Plus, Sliders, Trash2 } from "lucide-react";
import { useTranslation } from "../../hooks/useTranslation";
import { type ReaderMode, isTauri, useSettingsStore } from "../../stores/useSettingsStore";
import { progressBackend, type ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { legacyMangaSettings } from "../../stores/mangaReaderSettings";
import { useFeedback } from "../ui/FeedbackProvider";
import { ReaderExperiencePanel } from "./ReaderExperiencePanel";
import { StripPageGap } from "./StripPageGap";
import { FIT_MODES, READER_MODES, type FitMode } from "../../stores/readerExperience";
import { DEFAULT_READER_KEYBINDS, effectiveReaderKeys, isReservedReaderKey, readerKeyActions, savedReaderKeys, type ReaderKeyAction } from "../../features/reader/readerKeyboard";

export function ReaderSettingsPanel() {
  const { t,language } = useTranslation();
  const p=usePreferenceCopy();
  const modeLabel=(key:ReaderMode)=>t(({LTR:"mode_ltr",RTL:"mode_rtl",VERTICAL:"mode_vertical",WEBTOON:"mode_strip"} as const)[key]);
  const fitLabel=(key:FitMode)=>t(({FIT_SCREEN:"scaling_screen",FIT_WIDTH:"scaling_width",FIT_HEIGHT:"scaling_height",ORIGINAL_SIZE:"scaling_original",SMART_FIT:"scaling_smart"} as const)[key]);
  const store = useSettingsStore();
  const { confirm, notify } = useFeedback();
  const legacyCount = legacyMangaSettings(store.mangaSettingsOverrides).length;
  let legacyTarget: ProgressBackend | undefined;
  try { legacyTarget = progressBackend(store.serverBaseUrl, store.mockMode); } catch { /* Server setup can contain an incomplete URL. */ }
  const recoverLegacySettings = async () => {
    const target = legacyTarget;
    if (!target) return;
    const destination = target.isDemo ? t("shell_demo") : target.serverBaseUrl;
    if (!await confirm({ title:p.legacyQuestion,detail:interpolate(p.legacyDetail,{
      n:legacyCount.toLocaleString(language),target:destination,
    }),confirmLabel:p.legacyApply })) return;
    const assigned = useSettingsStore.getState().assignLegacyMangaOverrides(target);
    notify(assigned ? p.legacyDone : p.legacyChanged, assigned ? "success" : "info");
  };
  const [presetName, setPresetName] = useState("");
  const [addingPreset, setAddingPreset] = useState(false);
  const input=useRef<HTMLInputElement>(null);
  const opener=useRef<HTMLButtonElement>(null);
  const editing=useRef(false);
  useLayoutEffect(()=>{
    if(addingPreset)input.current?.focus();
    else if(editing.current)opener.current?.focus({preventScroll:true});
    editing.current=addingPreset;
  },[addingPreset]);
  const [recordingAction, setRecordingAction] = useState<ReaderKeyAction | null>(null);
  const [shortcutMessage, setShortcutMessage] = useState("");
  const toggle = "yomi-preference-toggle room-toggle";
  const activeKeys = effectiveReaderKeys(store.customKeybinds);
  const saveKeys = (action: ReaderKeyAction, keys: string[]) => store.setCustomKeybinds({ ...store.customKeybinds, [action]: keys });

  function recordShortcut(event: KeyboardEvent<HTMLButtonElement>, action: ReaderKeyAction) {
    if (recordingAction !== action || event.key === "Tab" || event.nativeEvent.isComposing) return;
    if (event.ctrlKey || event.altKey || event.metaKey) { setShortcutMessage(t("keys_single")); return; }
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const key = event.key.toLowerCase();
    if (key === "escape") {
      setRecordingAction(null);
      setShortcutMessage(t("keys_cancelled"));
      return;
    }
    const assigned = activeKeys.get(key);
    if (isReservedReaderKey(key)) setShortcutMessage(t("keys_reserved",{key:readerKeyName(key,t)}));
    else if (assigned) setShortcutMessage(t("keys_conflict",{key:readerKeyName(key,t),action:t(readerActionLabels[assigned])}));
    else {
      saveKeys(action, [...savedReaderKeys(store.customKeybinds, action), key]);
      setRecordingAction(null);
      setShortcutMessage(t("keys_saved",{key:readerKeyName(key,t),action:t(readerActionLabels[action])}));
    }
  }

  return <div className="space-y-6">
    {legacyCount > 0 && !store.legacyMangaOverridesBackend && <section className="rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="earlier-reader-settings-title">
      <h2 id="earlier-reader-settings-title" className="text-lg font-semibold text-white">{t("prefs_earlier")}</h2>
      <p className="mt-2 text-sm text-slate-400">{interpolate(p.legacy,{n:legacyCount.toLocaleString(language)})}</p>
      <p className="mt-3 break-all text-sm text-slate-300">{t("connection")} · <bdi>{legacyTarget?.isDemo?t("shell_demo"):legacyTarget?.serverBaseUrl??p.validUrl}</bdi></p>
      <button type="button" className="yomi-button yomi-button-secondary mt-4" disabled={!legacyTarget} onClick={() => void recoverLegacySettings()}>{p.legacyUse}</button>
    </section>}
    <section className="rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="reader-preferences-title">
      <h2 id="reader-preferences-title" className="flex items-center gap-2 text-lg font-semibold text-white"><BookOpen className="h-5 w-5 text-yomi-jade" />{t("prefs_reader")}</h2>
      <p className="mt-2 text-sm text-slate-400">{p.defaults}</p>
      <div className="mt-6 grid gap-5 sm:grid-cols-2">
        <label className="text-sm text-slate-300">{t("reader_mode")}<ThemedSelect id="reader-reading-mode" aria-label={t("reader_mode")} value={store.readerMode} onValueChange={(value) => store.setReaderMode(value as ReaderMode)} className="yomi-field mt-2 w-full">{READER_MODES.map((mode) => <option key={mode} value={mode}>{modeLabel(mode)}</option>)}</ThemedSelect></label>
        <label className="text-sm text-slate-300">{p.scaling}<ThemedSelect id="reader-page-scaling" aria-label={p.scaling} value={store.fitMode} onValueChange={(value) => store.setFitMode(value as FitMode)} className="mt-2 w-full">{FIT_MODES.map((mode) => <option key={mode} value={mode}>{fitLabel(mode)}</option>)}</ThemedSelect></label>
        <label className="text-sm text-slate-300">{p.zones}<ThemedSelect id="reader-navigation-zones" aria-label={p.zones} value={store.readerNavigationMode} onValueChange={(value) => store.setReaderNavigationMode(value as typeof store.readerNavigationMode)} className="yomi-field mt-2 w-full"><option value="edge">{p.edge}</option><option value="wide">{p.wide}</option><option value="disabled">{p.controls}</option></ThemedSelect></label>
        <label className="text-sm text-slate-300">{p.transitions}<ThemedSelect id="reader-page-transitions" aria-label={p.transitions} value={store.pageTransition} onValueChange={(value) => store.setPageTransition(value as typeof store.pageTransition)} className="yomi-field mt-2 w-full"><option value="none">{t("transition_none")}</option><option value="fade">{t("transition_fade")}</option><option value="slide">{t("transition_slide")}</option></ThemedSelect></label>
        {isTauri() && <>
        <label className="text-sm text-slate-300">{p.ahead}<ThemedSelect id="reader-download-ahead" aria-label={p.ahead} value={store.autoDownloadCount} onValueChange={(value) => store.setAutoDownloadCount(Number(value))} className="yomi-field mt-2 w-full"><option value={0}>{p.disabled}</option><option value={1}>{t("keys_next")}</option>{[3,5,10].map(n=><option key={n} value={n}>{interpolate(p.next,{n})}</option>)}</ThemedSelect></label>
        <label className="text-sm text-slate-300">{p.parallel}<ThemedSelect id="reader-concurrent-downloads" aria-label={p.parallel} value={store.downloadConcurrency} onValueChange={(value) => store.setDownloadConcurrency(Number(value))} className="yomi-field mt-2 w-full">{[1,2,3,4].map(n=><option key={n} value={n}>{n===2?"2 · "+p.recommended:n}</option>)}</ThemedSelect></label>
        </>}
      </div>
      <div className="reader-gap"><StripPageGap id="reader-long-strip-gap" value={store.experience.reader.stripPageGap} onChange={(stripPageGap) => store.updateExperience((current) => ({ reader: { ...current.reader, stripPageGap } }))} /></div>
      <div className="reader-basics"><label className={toggle}><input id="reader-infinite-reading" type="checkbox" checked={store.infiniteChapterReading} onChange={(event) => store.setInfiniteChapterReading(event.target.checked)} />{p.infinite}</label><label className={toggle}><input id="reader-auto-delete" type="checkbox" checked={store.autoDeleteReadChapters} onChange={(event) => store.setAutoDeleteReadChapters(event.target.checked)} />{t("auto_delete_read")}</label></div>
    </section>

    {!isTauri() && <div className="room-policy">
      <SettingsLink id="reader-download-ahead" to="/settings/offline#storage-ahead">
        {p.ahead} · {store.autoDownloadCount || t("reader_off")}
      </SettingsLink>
      {(store.mockMode || canSaveBrowserChapters()) && <SettingsLink id="reader-concurrent-downloads" to="/settings/offline#storage-parallel">
        {p.parallel} · {store.downloadConcurrency}
      </SettingsLink>}
    </div>}
    <ReaderExperiencePanel />
    <section className="rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="reader-presets-title">
      <h2 id="reader-presets-title" className="flex items-center gap-2 text-lg font-semibold text-white"><Palette className="h-5 w-5 text-yomi-jade" />{t("prefs_presets")}</h2>
      <p className="mt-2 text-sm text-slate-400">{p.presets}</p>
      <div className="mt-5 grid gap-3 xl:grid-cols-2">
        {store.settingsProfiles.map(preset=>{
          const nameId="preset-name-"+preset.id;
          const applyId="preset-apply-"+preset.id;
          const spread=preset.pageSpread==="DOUBLE_COVER"?"spread_cover":preset.pageSpread==="DOUBLE"?"spread_double":"spread_single";
          return <div key={preset.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-ink-950/30 p-3">
            <div className="min-w-0 flex-1 basis-40">
              <p id={nameId} dir="auto" className="break-words text-sm font-semibold text-slate-100">{preset.name}</p>
              <p className="mt-1 text-xs text-slate-400">{modeLabel(preset.readerMode)} · {fitLabel(preset.fitMode)} · {t(spread)}</p>
            </div>
            <div className="flex gap-2">
              <button id={applyId} type="button" aria-labelledby={applyId+" "+nameId} className="yomi-button yomi-button-secondary min-h-8 px-3"
                onClick={()=>store.applySettingsProfile(preset.id)}>{p.apply}</button>
              <button type="button" className="yomi-icon-button danger h-8 w-8" aria-label={interpolate(p.deletePreset,{name:preset.name})}
                onClick={()=>{store.deleteSettingsProfile(preset.id);(input.current??opener.current)?.focus()}}><Trash2 /></button>
            </div>
          </div>;
        })}
      </div>
      <div className="mt-5 border-t border-white/10 pt-5">
        {addingPreset ? <form className="flex max-w-lg flex-wrap gap-2" onKeyDown={event=>{
          if(event.nativeEvent.isComposing){event.stopPropagation();return}
          if(event.key==="Escape"){event.preventDefault();event.stopPropagation();setAddingPreset(false)}
        }} onSubmit={event=>{
          event.preventDefault();
          if(!presetName.trim())return;
          store.addSettingsProfile(presetName.trim(),{readerMode:store.readerMode,fitMode:store.fitMode,pageSpread:store.pageSpread});
          setPresetName("");setAddingPreset(false);
        }}>
          <input ref={input} dir="auto" className="yomi-field min-w-0 flex-1 basis-44" value={presetName}
            onChange={event=>setPresetName(event.target.value)} placeholder={p.presetName} aria-label={p.presetName}/>
          <button className="yomi-button yomi-button-primary" type="submit" disabled={!presetName.trim()}>{p.save}</button>
          <button className="yomi-button yomi-button-secondary" type="button" onClick={()=>setAddingPreset(false)}>{t("cancel")}</button>
        </form> : <button ref={opener} type="button" className="yomi-button yomi-button-secondary" onClick={()=>setAddingPreset(true)}><Plus />{p.saveLayout}</button>}
      </div>
    </section>

    <section className="rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-panel" aria-labelledby="reader-shortcuts-title">
      <h2 id="reader-shortcuts-title" className="flex items-center gap-2 text-lg font-semibold text-white"><Sliders className="h-5 w-5 text-yomi-jade" />{t("keys_title")}</h2>
      <label className="yomi-preference-choice mt-4 max-w-sm">{t("keys_scope")}
        <ThemedSelect id="reader-shortcut-scope" aria-label={t("keys_scope")} value={store.experience.reader.keyboardScope}
          onValueChange={(value) => store.updateExperience((current) => ({ reader: { ...current.reader, keyboardScope: value === "focused" ? "focused" : "reader" } }))}>
          <option value="reader">{t("keys_reader")}</option><option value="focused">{t("keys_surface")}</option>
        </ThemedSelect>
      </label>
      <p className="mt-2 text-sm text-slate-400">{t("keys_tip")}</p>
      <p role="status" className="mt-2 text-sm text-yomi-jade">{shortcutMessage}</p>
      <div className="shortcut-rows">{readerKeyActions.map((action) => {
        const label = t(readerActionLabels[action]);
        const saved = savedReaderKeys(store.customKeybinds, action);
        const keys = [...new Set(action === "toggleOverlay" ? ["escape", ...saved] : saved)];
        return <div key={action} className="shortcut-row">
          <div>
            <p className="text-sm font-semibold">{label}</p>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {keys.length ? keys.map((key) => <span key={key} className="inline-flex items-center gap-1 rounded border border-white/10 px-2 py-1">
                {readerKeyName(key,t)}{activeKeys.get(key) !== action && <span className="text-amber-200">· {t("keys_inactive")}</span>}
                {(key !== "escape" || action !== "toggleOverlay") && <button type="button" className="grid h-6 w-6 place-items-center rounded hover:bg-white/10" aria-label={t("keys_remove",{key:readerKeyName(key,t),action:label})} onClick={() => saveKeys(action, saved.filter((item) => item !== key))}>×</button>}
              </span>) : t("keys_none")}
            </div>
          </div>
          <button type="button" className="yomi-button yomi-button-secondary" aria-label={t("keys_assign",{action:label})} aria-pressed={recordingAction === action}
            onClick={(event) => { event.currentTarget.focus(); setShortcutMessage(""); setRecordingAction(recordingAction === action ? null : action); }}
            onBlur={() => setRecordingAction(null)} onKeyDown={(event) => recordShortcut(event, action)}>
            {t(recordingAction === action ? "keys_capture" : "keys_record")}
          </button>
        </div>;
      })}</div>
      <button type="button" className="yomi-button yomi-button-secondary mt-5" onClick={() => { store.setCustomKeybinds(DEFAULT_READER_KEYBINDS); setShortcutMessage(t("keys_restored")); }}>{t("keys_reset")}</button>
    </section>
  </div>;
}

import { useCallback, useEffect, useState } from "react";
import { isTauri } from "../../stores/useSettingsStore";
import type { ReaderExperience } from "../../stores/readerExperience";
import type { ReaderWakeState } from "./readerWake";
const fullscreenReaders = new Set<symbol>();
let enteredFullscreen = false;
const restoreFullscreenIfUnused = () => { queueMicrotask(() => { if (fullscreenReaders.size || !enteredFullscreen) return; enteredFullscreen = false; if (isTauri()) void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow().setFullscreen(false)).catch(() => undefined); else if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); }); };

export function useReaderDisplay(preferences: ReaderExperience, setControlsVisible: (visible: boolean) => void) {
  const [fullscreen, setFullscreen] = useState(false), [wakeState, setWakeState] = useState<ReaderWakeState>("off");
  const [fullscreenFailed, setFullscreenFailed] = useState(false);
  const toggleFullscreen = useCallback(async () => {
    setFullscreenFailed(false);
    try {
      if (isTauri()) { const window = (await import("@tauri-apps/api/window")).getCurrentWindow(); const previous = await window.isFullscreen(); await window.setFullscreen(!previous); enteredFullscreen = !previous; setFullscreen(!previous); restoreFullscreenIfUnused(); }
      else if (document.fullscreenElement) { await document.exitFullscreen(); enteredFullscreen = false; }
      else { await document.documentElement.requestFullscreen(); enteredFullscreen = true; }
    } catch { setFullscreenFailed(true); }
  }, []);
  useEffect(() => {
    const owner = Symbol(); fullscreenReaders.add(owner);
    const changed = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", changed);
    let active = true;
    if (isTauri()) void (async () => {
      const window = (await import("@tauri-apps/api/window")).getCurrentWindow(); const previous = await window.isFullscreen();
      if (!active) return;
      if (preferences.autoFullscreen && !previous) { await window.setFullscreen(true); enteredFullscreen = true; restoreFullscreenIfUnused(); }
      if (active) setFullscreen(previous || preferences.autoFullscreen);
    })().catch(() => { if (active && preferences.autoFullscreen) setFullscreenFailed(true); });
    else changed();
    return () => { active = false; fullscreenReaders.delete(owner); document.removeEventListener("fullscreenchange", changed); restoreFullscreenIfUnused(); };
  }, [preferences.autoFullscreen]);
  useEffect(() => {
    if (!preferences.keepAwake) { setWakeState("off"); return; }
    let active = true;
    let stop: (() => void) | undefined;
    void import("./readerWake").then(({ keepReaderAwake }) => {
      if (active) stop = keepReaderAwake(setWakeState);
    }).catch(() => { if (active) setWakeState("unavailable"); });
    return () => { active = false; stop?.(); };
  }, [preferences.keepAwake]);
  useEffect(() => {
    if (preferences.hideControlsOnScroll === "off") return;
    let start: number | undefined;
    const threshold = preferences.hideControlsOnScroll === "high" ? 24 : preferences.hideControlsOnScroll === "medium" ? 70 : 150;
    // Restoring a position, decoding a tall page and moving keyboard focus
    // can all scroll the document without a reading gesture.
    const controller = new AbortController();
    const options = { signal:controller.signal, passive:true, capture:true };
    const stop = () => { start = undefined; };
    const controls = ".yomi-reader-chrome,[role=dialog],button,input";
    const arm = (event: WheelEvent | TouchEvent) => {
      if (event.ctrlKey || ("touches" in event && event.touches.length !== 1) ||
          !(event.target instanceof Element) || event.target.closest(controls) ||
          document.activeElement?.closest(controls)) return stop();
      start ??= window.scrollY;
    };
    for (const event of ["wheel","touchmove"] as const) window.addEventListener(event,arm,options);
    for (const event of ["scrollend","focusin","pointerdown","keydown","blur"]) window.addEventListener(event,stop,options);
    window.addEventListener("scroll", () => {
      if (start !== undefined && Math.abs(window.scrollY-start) >= threshold) {
        stop();
        setControlsVisible(false);
      }
    }, options);
    return () => controller.abort();
  }, [preferences.hideControlsOnScroll, setControlsVisible]);
  return { fullscreen, fullscreenFailed, toggleFullscreen, wakeState };
}

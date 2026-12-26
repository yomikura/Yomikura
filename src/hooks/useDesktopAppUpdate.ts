import {defer,remaining,type Deferral} from "../utils/releaseNotice";
import { createContext, useContext, useCallback, useEffect, useRef, useState } from "react";
import type { DownloadEvent, Update } from "@tauri-apps/plugin-updater";
import type { UpdateBlock, UpdateProgress } from "../utils/desktopUpdate";
import type { updateFailure, UpdatePhase } from "../utils/updateFailure";

async function describeFailure(failure: unknown, phase: UpdatePhase) {
  try {
    const { updateFailure } = await import("../utils/updateFailure");
    return updateFailure(failure, phase);
  } catch {
    return { key: "room_failed" as const, message: "Update tools unavailable. Reopen Yomikura to retry.", details: String(failure).slice(0, 4000) };
  }
}

export const DesktopUpdates = createContext<ReturnType<typeof useUpdateOwner> | null>(null);

export function useDesktopAppUpdate() {
  const updates = useContext(DesktopUpdates);
  if (!updates) throw new Error("Desktop update owner is missing.");
  return updates;
}

// The shell banner and Settings must always act on the same native offer.
export function useUpdateOwner() {
  const [update, setUpdate] = useState<Update | null>(null);
  const [error, setError] = useState<ReturnType<typeof updateFailure> | null>(null);
  const [block, setBlock] = useState<UpdateBlock | null>(null);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [installing, setInstalling] = useState(false);
  const request = useRef(0);
  const [hiddenUntil,setHiddenUntil]=useState(0);
  const [progress,setProgress]=useState<UpdateProgress>();
  useEffect(()=>{
    if(!hiddenUntil || !Number.isFinite(hiddenUntil))return;
    const timer=window.setTimeout(()=>setHiddenUntil(0),Math.max(0,hiddenUntil-Date.now()));
    return ()=>clearTimeout(timer);
  },[hiddenUntil]);
  const postpone=(version:string,kind:Deferral)=>{
    if(!update || update!==current.current || version!==update.version || active.current || !defer(version,kind))return false;
    setHiddenUntil(Date.now()+remaining(version));
    return true;
  };

  // A Tauri offer owns a native resource, including any downloaded bytes.
  // An install in flight retains its handle until the checkpoint or handoff ends.
  const current = useRef<Update | null>(null);
  const active = useRef<Update | null>(null);
  const retire = useCallback(() => {
    const previous = current.current;
    current.current = null;
    if (previous && previous !== active.current) void previous.close().catch(() => undefined);
  }, []);
  useEffect(() => () => { request.current++; retire(); }, [retire]);

  const refresh = useCallback(async (manual=false) => {
    if (active.current) return;
    retire();
    const ticket = ++request.current;
    setHiddenUntil(0);
    setUpdate(null);
    setError(null);
    setBlock(null);
    setChecked(true);
    setChecking(true);
    try {
      const { checkStableDesktopUpdate } = await import("../utils/desktopUpdate");
      if (ticket !== request.current) return;
      const available = await checkStableDesktopUpdate();
      if (ticket === request.current) {
        current.current = available;
        const delay=available && !manual?remaining(available.version):0;
        setHiddenUntil(delay?Date.now()+delay:0);
        setUpdate(available);
      }
      else await available?.close().catch(() => undefined);
    } catch (failure) {
      const problem = await describeFailure(failure, "checking");
      if (ticket === request.current) setError(problem);
    } finally {
      if (ticket === request.current) setChecking(false);
    }
  }, [retire]);

  const install = async (onProgress?: (event: DownloadEvent) => void) => {
    if (!update || current.current !== update || active.current) return;
    active.current = update;
    setHiddenUntil(0);
    setInstalling(true);
    setProgress({step:"download",loaded:0});
    setError(null);
    setBlock(null);
    let phase: UpdatePhase = "installing";
    try {
      const { installDesktopUpdate, trackTransfer } = await import("../utils/desktopUpdate");
      if (current.current !== update) return;
      let live = true;
      const transfer = trackTransfer(setProgress);
      try {
        setBlock(await installDesktopUpdate(update, next => {
          phase = next;
          transfer.advance(next);
        }, event => {
          if (!live || current.current !== update) return;
          transfer.event(event);
          onProgress?.(event);
        }));
      } finally { live = false; }
    } catch (failure) {
      setError(await describeFailure(failure, phase));
      // Never offer a second install after a failed restart.
      if ((phase as UpdatePhase) === "restarting") {
        retire();
        setUpdate(null);
      }
    } finally {
      active.current = null;
      if (current.current !== update) void update.close().catch(() => undefined);
      setInstalling(false);
      setProgress(undefined);
    }
  };

  return { update, error, block, checked, checking, installing, refresh, install, progress, postpone, deferred:!!hiddenUntil };
}

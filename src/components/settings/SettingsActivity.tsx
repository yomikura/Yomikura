import { useLayoutEffect, useRef, type KeyboardEventHandler, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";

type Keys = KeyboardEventHandler<HTMLDivElement>;
type Slot = { node: HTMLDivElement; keys: Keys };

// Move only the controls into the active Settings dialog. The shell keeps its one
// owner for each job, including confirmations and polling across navigation.
const useSlot = create<Slot | null>(() => null);

export function SettingsActivitySlot({ onKeyDown }: { onKeyDown: Keys }) {
  const host = useRef<HTMLDivElement>(null);
  const keys = useRef(onKeyDown);
  keys.current = onKeyDown;
  useLayoutEffect(() => {
    const slot: Slot = { node: host.current!, keys: event => keys.current(event) };
    useSlot.setState(slot, true);
    return () => {
      if (useSlot.getState() === slot) useSlot.setState(null, true);
    };
  }, []);
  return <div className="contents" ref={host} />;
}

export function SettingsActivity({ children }: { children: ReactNode }) {
  const slot = useSlot();
  // Portal events bubble through the shell. Forward Tab and Escape to Settings.
  return slot ? createPortal(<div className="contents" onKeyDown={slot.keys}>{children}</div>, slot.node) : children;
}

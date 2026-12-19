import type { ProgressBackend } from "../api/suwayomi/backendIdentity";
import type { Detail, Kind } from "./noticeModel";

export const signalName = "yomikura:notification-signal";
export type Signal = Detail & {kind: Kind | "watchServer" | "watchLibrary" | "closeDevice" | "closeLibrary";
  backend?: ProgressBackend; id?:number; server?:boolean};

// No titles, source messages, paths or user text in notification contents.
export function signal(kind:Signal["kind"],backend?:ProgressBackend,id?:number,server?:boolean,detail?:Detail) {
  if(typeof window !== "undefined") window.dispatchEvent(new CustomEvent<Signal>(signalName,{detail:{...detail,kind,backend,id,server}}));
}

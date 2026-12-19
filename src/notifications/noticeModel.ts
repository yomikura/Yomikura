import {quietForChapterNotices, type ChapterNoticePreferences} from "../stores/chapterNoticePreferences";

export const categories = {
  chapters:"New chapter releases",
  libraryProgress:"Library check progress",
  libraryDone:"Library check results",
  libraryError:"Library check failures",
  downloadProgress:"Download progress",
  downloadDone:"Completed downloads",
  downloadError:"Download failures",
  backup:"Backup failures",
  sync:"Sync needs attention",
} as const;
export type Category = keyof typeof categories;
export type Kind = Category | "test";
export type Choices = Record<Category,boolean> & {enabled:boolean; background:boolean; private:boolean};
export const defaults:Choices = {enabled:false, background:true, private:true,
  chapters:false, libraryProgress:false, libraryDone:true, libraryError:true,
  downloadProgress:false, downloadDone:true, downloadError:true, backup:true, sync:true};

export function parseChoices(raw:string|null):Choices {
  const result = {...defaults};
  try {
    const stored = JSON.parse(raw || "{}");
    for(const key of Object.keys(defaults) as (keyof Choices)[]) {
      if(typeof stored[key]==="boolean") result[key]=stored[key];
    }
  } catch { return {...defaults}; }
  return result;
}

export type Notice = {kind:Kind; run?:number; percent?:number; server?:boolean};
export function group({kind,server}:Notice) {
  return kind.startsWith("library") ? "library" : kind.startsWith("download") ? server ? "server" : "device" : kind;
}
export function percentage(done:number, total:number) {
  return Number.isFinite(done) && Number.isFinite(total) && total>0 && done>=0
    ? Math.min(100, Math.floor(done/total*100)) : undefined;
}
export function message(event:Notice, hide:boolean) {
  const pc=event.percent;
  const progress=pc!=null && Number.isInteger(pc) && pc>=0 && pc<=100 ? " · "+pc+"%" : "";
  if(event.kind==="test") return "Notifications are ready. Open notification settings.";
  if(hide) return "Open Yomikura to review activity.";
  switch(event.kind){
    case "chapters": return "New unread chapters are available.";
    case "libraryProgress": return "Checking your library"+progress;
    case "libraryDone": return "Library check finished.";
    case "libraryError": return "Your library check needs attention.";
    case "downloadProgress": return (event.server ? "Downloading on the server" : "Saving on this device")+progress;
    case "downloadDone": return event.server ? "Download saved on the server." : "Download saved on this device.";
    case "downloadError": return event.server ? "A server download needs attention." : "A device download needs attention.";
    case "backup": return "A backup needs attention.";
    case "sync": return "Your reading progress or tracker needs review.";
  }
}
export function canSend(kind:Kind, choices:Choices, clock:ChapterNoticePreferences,
  privacy:boolean, focused:boolean, now=new Date()) {
  if(!choices.enabled || privacy || quietForChapterNotices(clock,now))return false;
  if(kind==="test")return true;
  return choices[kind] && !(choices.background && focused);
}

export const choiceKey="yomikura-system-notifications-v1";
export const preferenceEvent="yomikura:alerts-changed";
export function snapshot() {
  try {return localStorage.getItem(choiceKey)} catch {return null}
}
export function subscribe(listener:()=>void){
  window.addEventListener("storage",listener);
  window.addEventListener(preferenceEvent,listener);
  return ()=>{window.removeEventListener("storage",listener);window.removeEventListener(preferenceEvent,listener)};
}

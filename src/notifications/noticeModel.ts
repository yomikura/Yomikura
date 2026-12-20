import type {Action} from "./actions";
import type {ProgressBackend} from "../api/suwayomi/backendIdentity";
import {quietForChapterNotices, type ChapterNoticePreferences} from "../stores/chapterNoticePreferences";

export const categories = ["chapters","libraryProgress","libraryDone","libraryError","downloadProgress","downloadDone","downloadError","backup","sync"] as const;
export type Category = typeof categories[number];
export type Kind = Category | "test";
export type Choices = Record<Category,boolean> & {enabled:boolean; background:boolean; private:boolean; artwork:boolean};
export const defaults:Choices = {enabled:false, background:true, private:true,artwork:false,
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

export type Detail={task?:Action; book?:{backend:ProgressBackend;id:number}; count?:number; books?:number; done?:number; total?:number};
export type Notice = Detail & {kind:Kind; run?:number; percent?:number; server?:boolean};
export function group({kind,server}:Notice) {
  return kind.startsWith("library") ? "library" : kind.startsWith("download") ? server ? "server" : "device" : kind;
}
export function percentage(done:number, total:number) {
  return Number.isFinite(done) && Number.isFinite(total) && total>0 && done>=0
    ? Math.min(100, Math.floor(done/total*100)) : undefined;
}
type AlertCopy = typeof import("../locales/alerts/en.json");
export function message(event:Notice, hide:boolean, copy:AlertCopy, language:string) {
  if(event.kind==="test")return copy.alert_test;
  if(hide)return copy.alert_discreet;
  const {count,books,done,total,percent,kind,server}=event;
  if(kind==="chapters"){
    if(!count || !books || !Number.isInteger(count) || !Number.isInteger(books) ||
      books<1 || count<books || count>100)return copy.alert_chapters;
    if(count===1)return copy.alert_single;
    return (books===1?copy.alert_oneBook:copy.alert_many)
      .replace("{count}",count.toLocaleString(language)+(count===100?"+":""))
      .replace("{books}",books.toLocaleString(language));
  }
  if(kind==="downloadProgress" || kind==="libraryProgress"){
    const title=kind==="libraryProgress"?copy.alert_libraryProgress:server?copy.alert_serverProgress:copy.alert_deviceProgress;
    const parts=[title];
    if(percent!=null && Number.isInteger(percent) && percent>=0 && percent<=100)
      parts.push(new Intl.NumberFormat(language,{style:"percent"}).format(percent/100));
    if(total && done!=null && Number.isSafeInteger(done) && Number.isSafeInteger(total) && done>=0 && done<=total)
      parts.push((kind==="libraryProgress"?copy.alert_titles:copy.alert_pages)
        .replace("{done}",done.toLocaleString(language)).replace("{total}",total.toLocaleString(language)));
    return parts.join(" · ");
  }
  if(kind==="downloadDone")return server?copy.alert_serverDone:copy.alert_deviceDone;
  if(kind==="downloadError")return server?copy.alert_serverError:copy.alert_deviceError;
  return copy[`alert_${kind}`];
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

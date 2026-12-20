import {extraReadingCopy,prepareReadingCopy,supportedLanguage} from "../locales/translations";
import {arm,retire,views} from "./actions";
import {miniature} from "./miniature";
import {isTauri, useSettingsStore} from "../stores/useSettingsStore";
import {canSend,group,message,parseChoices,snapshot,type Notice,type Choices} from "./noticeModel";
import {quickOwner} from "../app/quickDraft";

export type PermissionState = NotificationPermission | "unavailable";
export async function permission():Promise<PermissionState>{
  try {
    if(isTauri()) return await (await import("@tauri-apps/api/core")).invoke<PermissionState>("notification_permission");
    if(!window.isSecureContext || !("Notification" in window) || !navigator.serviceWorker ||
      typeof ServiceWorkerRegistration.prototype.showNotification!=="function")return "unavailable";
    return Notification.permission;
  } catch {return "unavailable"}
}

export function mayEnable(owner:string) {
  const state=useSettingsStore.getState();
  if(!owner || owner!==quickOwner() || !state.hasHydrated || state.experience.incognito ||
     state.experience.privacyCurtain || document.querySelector(".yomi-privacy-curtain"))return false;
  if(isTauri())return true;
  try{
    const stored=JSON.parse(localStorage.getItem("yomikura-settings")||"null")?.state;
    return !!stored && stored.activeProfileId===state.activeProfileId && stored.mockMode===state.mockMode &&
      stored.serverBaseUrl===state.serverBaseUrl && !stored.experience?.incognito && !stored.experience?.privacyCurtain;
  }catch{return false}
}
export function permitted(value:PermissionState|undefined){
  return value==="granted" || isTauri() && value==="default";
}
function allowed(event:Notice,owner:string,prefs:Choices) {
  const state=useSettingsStore.getState();
  const {incognito,privacyCurtain,chapterNotices}=state.experience;
  if(!mayEnable(owner) || snapshot()===null ||
    !canSend(event.kind,prefs,chapterNotices,incognito || privacyCurtain || !!document.querySelector(".yomi-privacy-curtain"),
      document.visibilityState==="visible" && document.hasFocus())) return false;
  if(isTauri())return true;
  try {
    const stored=JSON.parse(localStorage.getItem("yomikura-settings")||"null")?.state;
    const quiet=stored.experience?.chapterNotices;
    return (quiet?.quietFrom??"")===chapterNotices.quietFrom && (quiet?.quietUntil??"")===chapterNotices.quietUntil;
  } catch {return false}
}
const prefix="yomikura.";

let pending=Promise.resolve();
const serialized=<T>(work:()=>Promise<T>)=>{
  const run=async()=>navigator.locks ? navigator.locks.request("yomikura-system-alerts",work) : work();
  const next=pending.then(run,run);
  pending=next.then(()=>undefined,()=>undefined);
  return next;
};
function registration(){
  return navigator.serviceWorker?.getRegistration(document.baseURI).then(reg=>
    reg?.active && reg.scope===new URL(".",document.baseURI).href ? reg : undefined);
}
// An idle queue in a second window must never remove a terminal result.
export function clearAlerts(slot?:string,progressOnly=false) {
  return serialized(async()=>{
    if(progressOnly && slot && !JSON.parse(localStorage.getItem("yomikura-alert-stamp:"+slot)??"null")?.progress)return;
    retire(slot);
    if(isTauri()){
      await (await import("@tauri-apps/api/core")).invoke("clear_system_notifications",{slot:slot??null});
    }else if(navigator.serviceWorker && "Notification" in window && Notification.permission==="granted"){
      const reg=await registration();
      for(const n of await reg?.getNotifications()??[]){
        if(slot ? n.tag===prefix+slot : n.tag.startsWith(prefix)) n.close();
      }
    }
  }).catch(()=>undefined);
}

export function sendAlert(event:Notice,owner=quickOwner()) {
  const initial=snapshot();
  const valid=()=>initial===snapshot() && allowed(event,owner,parseChoices(initial));
  if(!valid())return Promise.resolve(false);
  const deliver=async()=>{
    if(!valid() || !permitted(await permission()))return false;
    const prefs=parseChoices(initial), slot=group(event);
    const progress=event.kind.endsWith("Progress");
    const now=Date.now();
    const tag=prefix+slot;
    const signature=JSON.stringify([event.kind,event.kind==="chapters" ? event.run : null]);
    const dedup="yomikura-alert-stamp:"+slot;
    try {
      const stamp=JSON.parse(localStorage.getItem(dedup)??"null");
      // Show the first measured value immediately after an indeterminate start.
      const measured=progress && !prefs.private && (event.percent??0)>0;
      if(event.kind!=="test" && !(measured && !stamp?.measured) && now >= stamp?.at && now-stamp.at < (event.kind==="chapters" ? 86400000 : progress ? 8000 : event.kind==="sync" || event.kind==="backup" ? 900000 : 4500) &&
         (stamp?.signature===signature || progress && stamp?.progress))return false;
    }catch {return false}
    const art=event.book && prefs.artwork && !prefs.private && !progress ?
      await miniature(event.book,isTauri()) : undefined;
    if(!valid())return false;
    const task=prefs.private?undefined:event.task;
    const token=task?crypto.randomUUID():undefined;
    if(isTauri()){
      const {invoke}=await import("@tauri-apps/api/core");
      if(!valid())return false;
      const language=supportedLanguage(useSettingsStore.getState().language);
      const extra=token || art || event.count || event.total || language!=="en" ? {
        ...(language!=="en" && {language}),
        token,action:task?.name,art, count:event.count,books:event.books,done:event.done,total:event.total
      }:undefined;
      await invoke("show_system_notification",{...(extra?{extra}:{}),kind:event.kind, server:!!event.server, percent:event.percent??null,
        discreet:prefs.private, background:event.kind!=="test" && prefs.background});
    }else{
      const reg=await registration();
      if(!reg || !valid())return false;
      // Complete any lazy import before asking the worker which window
      // is active. There must be no extra await before showNotification.
      const language=supportedLanguage(useSettingsStore.getState().language);
      await prepareReadingCopy(language);
      const copy=extraReadingCopy(language);
      if(!valid() || !copy?.alert_open)return false;
      const messages=copy as typeof import("../locales/alerts/en.json");
      let clientId:string|undefined;
      {
        // A second window may be reading the same library in the foreground.
        const channel=new MessageChannel();
        const away=await new Promise<boolean|null>(resolve=>{
          const timeout=window.setTimeout(()=>resolve(null),1500);
          channel.port1.onmessage=e=>{
            clearTimeout(timeout);
            clientId=e.data?.id;
            resolve(typeof e.data==="boolean"?e.data:e.data?.away===true);
          };
          reg.active?.postMessage({type:"yomikura-away"},[channel.port2]);
        });
        channel.port1.close();
        if(away===null || (!away && prefs.background && event.kind!=="test") || !valid())return false;
      }
      const body=message(event,prefs.private,messages,language);
      const actions=[{action:"view",title:prefs.private?messages.alert_open:messages[views[slot as keyof typeof views]]}];
      if(task && clientId)actions.unshift({action:task.name,title:messages[`alert_${task.name}`]});
      const max=(Notification as typeof Notification & {maxActions?:number}).maxActions??0;
      const options:NotificationOptions & {renotify:boolean; actions:typeof actions}={
        body,tag,icon:new URL("yomikura-logo.png",reg.scope).href,
        data:{slot,token,clientId},actions:actions.slice(0,max),renotify:false,...(progress?{silent:true}:{}),
      };
      if(typeof art==="string")options.icon=art;
      await reg.showNotification("Yomikura",options);
    }
    if(!valid()) {void clearAlerts(slot);return false}
    // A suppressed, failed or timed-out replacement leaves the old alert usable.
    arm(slot,task,token,()=>initial===snapshot() && mayEnable(owner) &&
      (isTauri() || Notification.permission==="granted"));
    try{localStorage.setItem(dedup,JSON.stringify({at:now,signature,progress,measured:progress && !prefs.private && (event.percent??0)>0}))}catch{/* optional coalescing */}
    return true;
  };
  return serialized(deliver).catch(()=>false);
}

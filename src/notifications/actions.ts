import { promptText } from "../locales/alertPrompts";
import {useTranslation} from "../hooks/useTranslation";
import {useEffect,useRef} from "react";
import {useLocation,useNavigate} from "react-router-dom";
import {useFeedback} from "../components/ui/FeedbackProvider";
import {quickOwner} from "../app/quickDraft";
import {isTauri} from "../stores/useSettingsStore";
import {snapshot, type Notice} from "./noticeModel";

export type Action = {name:"pause"|"seen"|"read"; run:(valid:()=>boolean)=>Promise<string|undefined>};
export const views={library:"alert_viewUpdates",chapters:"alert_viewUpdates",server:"alert_viewDownloads",device:"alert_viewDownloads",
  backup:"alert_viewBackups",sync:"alert_viewSync",test:"alert_viewSettings"} as const;
type Intent={task:Action;token:string;expires:number;valid:()=>boolean};
const pending=new Map<string,Intent>();
export function retire(slot?:string){
  if(slot)pending.delete(slot);else pending.clear();
}
export function arm(slot:string,task:Notice["task"],token:string|undefined,valid:()=>boolean){
  retire(slot);
  if(!task || !token)return;
  pending.set(slot,{task,token,expires:Date.now()+15*60_000,valid});
  return token;
}
export async function consume(token:string,action:string){
  const match=[...pending.entries()].find(([,i])=>i.token===token && i.task.name===action);
  if(!token || !match)return;
  const [slot,i]=match;
  if(!i.valid() || Date.now()>i.expires){retire(slot);return}
  // Claim synchronously. Invalidate even an in-flight action on replacement.
  i.token="";
  const valid=()=>pending.get(slot)===i && i.valid() && Date.now()<=i.expires;
  try{return await i.task.run(valid)}
  finally{if(pending.get(slot)===i)retire(slot)}
}

export function useNotificationActions(){
  const navigate=useNavigate();
  const {t}=useTranslation();
  const copy=useRef(t);
  copy.current=t;
  const {pathname,key}=useLocation();
  const {notify,confirm}=useFeedback();
  useEffect(()=>{
    let mounted=true;
    const run=async({token,action}:{token:string;action:string})=>{
      if(!token || !action)return;
      const owner=quickOwner(), before=snapshot(), url=location.href;
      const editing=()=>document.querySelector('[aria-modal=true],input:focus,textarea:focus,[contenteditable]:focus');
      const prior=editing();
      const blocked=()=>document.querySelector('dialog[open],[data-yomi-confirm],[data-yomi-text-request],.yomi-privacy-curtain');
      if(blocked()){notify(promptText(copy.current, "alerts_finish"));return}
      if(action==="read" && (/^\/(reader|settings|manga)(\/|$)/.test(pathname) || prior)){
        if(!await confirm({title:promptText(copy.current, "alerts_ask"),detail:promptText(copy.current, "alerts_leave"),confirmLabel:promptText(copy.current, "alert_read"),cancelLabel:promptText(copy.current, "reader_stay_here")}))return;
      }
      try{
        const result=await consume(token,action);
        if(!mounted || !owner || owner!==quickOwner() || before!==snapshot())return;
        if(result && /^\/reader\/\d+$/.test(result)){
          const editor=editing();
          if(!blocked() && (!editor || editor===prior) && url===location.href)navigate(result);
        }else if(result)notify(promptText(copy.current, action==="pause"?"alerts_paused":"alerts_seen"),"success");
        else notify(promptText(copy.current, "alerts_changed"));
      }catch{notify(promptText(copy.current, "alerts_failed"),"error")}
    };
    const native=(e:Event)=>void run((e as CustomEvent).detail);
    const web=(e:MessageEvent)=>{
      if(e.data?.type==="yomikura-action" && e.source && e.source===navigator.serviceWorker.controller && e.origin===location.origin)
        void run(e.data);
    };
    if(isTauri())window.addEventListener("yomikura:toast-action",native);
    else navigator.serviceWorker?.addEventListener("message",web);
    return ()=>{
      mounted=false;
      window.removeEventListener("yomikura:toast-action",native);
      navigator.serviceWorker?.removeEventListener("message",web);
    };
  },[navigate,notify,confirm,pathname,key]);
}

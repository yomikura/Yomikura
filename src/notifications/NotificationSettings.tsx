import {useTranslation} from "../hooks/useTranslation";
import type {TranslationKey} from "../locales/translations";
import {useEffect,useRef,useState,useSyncExternalStore} from "react";
import {Bell, BellOff} from "lucide-react";
import {isTauri,useSettingsStore} from "../stores/useSettingsStore";
import {categories,choiceKey,parseChoices,preferenceEvent,snapshot,subscribe,type Choices} from "./noticeModel";
import {quickOwner} from "../app/quickDraft";
import {mayEnable,permitted,clearAlerts,permission,sendAlert,type PermissionState} from "./delivery";
import {quietForChapterNotices} from "../stores/chapterNoticePreferences";
import "./notifications.css";

export default function NotificationSettings(){
  const raw=useSyncExternalStore(subscribe,snapshot);
  const choices=parseChoices(raw);
  const [access,setAccess]=useState<PermissionState>();
  const {t}=useTranslation();
  const [feedback,setFeedback]=useState<TranslationKey>();
  const [pending,setPending]=useState<"notify_checking"|"notify_wait"|"notify_sending">();
  const busy=!!pending;
  const {experience,updateExperience,mockMode}=useSettingsStore();
  const {chapterNotices:clock,incognito,privacyCurtain}=experience;
  const desktop=isTauri();
  const generation=useRef(0);
  const owner=quickOwner();
  useEffect(()=>{
    const invalidate=()=>{generation.current++;setPending(undefined);setFeedback(undefined)};
    const storage=(e:StorageEvent)=>{if(!e.key || e.key===choiceKey || !mayEnable(owner))invalidate()};
    window.addEventListener("storage",storage);
    window.addEventListener(preferenceEvent,invalidate);
    return ()=>{
      invalidate();
      window.removeEventListener("storage",storage);
      window.removeEventListener(preferenceEvent,invalidate);
    };
  },[owner,incognito,privacyCurtain]);
  useEffect(()=>{
    const check=()=>void permission().then(setAccess);
    check();window.addEventListener("focus",check);
    return ()=>window.removeEventListener("focus",check);
  },[]);
  const save=(patch:Partial<Choices>)=>{
    try{
      const next={...parseChoices(snapshot()),...patch};
      localStorage.setItem(choiceKey,JSON.stringify(next));
      window.dispatchEvent(new Event(preferenceEvent));
      setFeedback(undefined);
      void clearAlerts();
    }catch{setFeedback("notify_saveError")}
  };
  const enable=async()=>{
    const version=generation.current;
    if(!mayEnable(owner)){setFeedback("notify_reopen");return}
    setFeedback(undefined);
    setPending(desktop?"notify_checking":"notify_wait");
    try{
      const status=desktop ? await permission() : await Notification.requestPermission();
      if(version!==generation.current || raw!==snapshot() || !mayEnable(owner))return;
      setAccess(status);
      if(permitted(status))save({enabled:true});
    }catch{if(version===generation.current)setFeedback("notify_requestError")}
    finally{if(version===generation.current)setPending(undefined)}
  };
  const test=async()=>{
    const version=generation.current;
    setFeedback(undefined);
    setPending("notify_sending");
    const ok=!quietForChapterNotices(clock,new Date()) && await sendAlert({kind:"test"});
    if(version===generation.current && raw===snapshot() && mayEnable(owner))
      setFeedback(ok?"notify_sent":"notify_failed");
    if(version===generation.current)setPending(undefined);
  };
  const blocked=incognito || privacyCurtain;
  const on=choices.enabled && permitted(access);
  const BellIcon=on?Bell:BellOff;
  const time=(patch:Partial<typeof clock>)=>{
    updateExperience(s=>({chapterNotices:{...s.chapterNotices,...patch}}));
    void clearAlerts();
  };
  const option=(key:keyof Choices,label:string,detail?:string)=><label className="yomi-preference-toggle" key={key}>
    <span><strong>{label}</strong>{detail && <small>{detail}</small>}</span>
    <input type="checkbox" aria-label={label} checked={choices[key] && (key!=="chapters" || clock.enabled)}
      disabled={key==="chapters" && mockMode} onChange={e=>{
        if(key==="chapters" && e.target.checked && !clock.enabled)time({enabled:true});
        save({[key]:e.target.checked});
      }}/>
  </label>;
  return <section className="yomi-reader-preferences system-notices" aria-labelledby="system-notifications">
    <h2 id="system-notifications" tabIndex={-1}><BellIcon aria-hidden="true" data-ringing={!blocked && pending==="notify_sending" || undefined}/>{t("notify_title")}</h2>
    <p>{desktop?t("notify_desktop"):t("notify_web")}</p>
    <div className="notice-access">
      <span role="status">{blocked?t("notify_paused"):pending?t(pending):on?t("notify_on"):access==="denied"?t("notify_blocked"):access==="unavailable"?t("notify_unavailable"):access==="default" && choices.enabled?t("notify_permission"):access?t("notify_off"):t("notify_checking")}</span>
      {on && <button className="yomi-button yomi-button-secondary" type="button" disabled={busy || blocked} onClick={()=>void test()}>{t("notify_test")}</button>}
      {access==="default" && choices.enabled && !desktop && <button type="button" className="yomi-button yomi-button-secondary" disabled={busy || blocked} onClick={()=>void enable()}>{t("notify_allow")}</button>}
      {choices.enabled ? <button className="yomi-button yomi-button-secondary" type="button" onClick={()=>save({enabled:false})}>{t("notify_disable")}</button> :
        <button className="yomi-button yomi-button-primary" type="button" disabled={busy || blocked || !access || access==="denied" || access==="unavailable"} onClick={()=>void enable()}>{t("notify_enable")}</button>}
    </div>
    {access==="denied" || access==="unavailable" ? <p>{desktop?t("notify_windowsHelp"):t("notify_webHelp")}</p>:
      <p>{desktop?t("notify_windowsHint"):t("notify_webHint")}</p>}
    {blocked && <p role="status">{t("notify_privacy")}</p>}
    {feedback && <p role="status">{t(feedback)}</p>}
    {choices.enabled && <>
      {option("background",t("notify_background"),t("notify_backgroundHint"))}
      {option("private",t("notify_private"),t("notify_privateHint"))}
      {!choices.private && option("artwork",t("notify_art"),t("notify_artHint"))}
      <h3>{t("notify_topics")}</h3>
      <p>{t("notify_silent")} {choices.private && t("notify_percent")}</p>
      <div className="notice-topics">
      {categories.map(k=>option(k,t(`notify_${k}`), k==="chapters" ?
        (mockMode?t("notify_demo"):t("notify_follow")) : undefined))}
      </div>
      <h3>{t("notify_quiet")}</h3>
      <div className="yomi-preference-grid">
        <label className="yomi-preference-choice">{t("notify_from")}<input type="time" className="yomi-field" value={clock.quietFrom} onChange={e=>time({quietFrom:e.target.value})}/></label>
        <label className="yomi-preference-choice">{t("notify_until")}<input type="time" className="yomi-field" value={clock.quietUntil} onChange={e=>time({quietUntil:e.target.value})}/></label>
      </div>
      <p>{t("notify_hours")}</p>
    </>}
  </section>;
}

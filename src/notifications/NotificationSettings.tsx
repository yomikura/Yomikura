import {useEffect,useRef,useState,useSyncExternalStore} from "react";
import {Bell, BellOff} from "lucide-react";
import {isTauri,useSettingsStore} from "../stores/useSettingsStore";
import {categories,choiceKey,parseChoices,preferenceEvent,snapshot,subscribe,type Choices,type Category} from "./noticeModel";
import {quickOwner} from "../app/quickDraft";
import {mayEnable,permitted,clearAlerts,permission,sendAlert,type PermissionState} from "./delivery";
import {quietForChapterNotices} from "../stores/chapterNoticePreferences";
import "./notifications.css";

export default function NotificationSettings(){
  const raw=useSyncExternalStore(subscribe,snapshot);
  const choices=parseChoices(raw);
  const [access,setAccess]=useState<PermissionState>();
  const [feedback,setFeedback]=useState("");
  const [busy,setBusy]=useState(false);
  const {experience,updateExperience,mockMode}=useSettingsStore();
  const {chapterNotices:clock,incognito,privacyCurtain}=experience;
  const desktop=isTauri();
  const generation=useRef(0);
  const owner=quickOwner();
  useEffect(()=>{
    const invalidate=()=>{generation.current++};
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
      setFeedback("");
      void clearAlerts();
    }catch{setFeedback("This device could not save notification settings.")}
  };
  const enable=async()=>{
    const version=generation.current;
    if(!mayEnable(owner)){setFeedback("Reopen your active library before enabling notifications.");return}
    setBusy(true);
    try{
      const status=desktop ? await permission() : await Notification.requestPermission();
      setAccess(status);
      if(version===generation.current && raw===snapshot() && mayEnable(owner) && permitted(status))save({enabled:true});
    }catch{setFeedback("Permission could not be requested. Check your system settings.")}
    finally{setBusy(false)}
  };
  const test=async()=>{
    setBusy(true);
    const ok=!quietForChapterNotices(clock,new Date()) && await sendAlert({kind:"test"});
    setFeedback(ok?"Sent to the system. Focus or Do Not Disturb may hide the banner.":"Could not send. Check quiet hours, permissions and the app connection.");
    setBusy(false);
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
    <h2 id="system-notifications" tabIndex={-1}><BellIcon aria-hidden="true"/>System notifications</h2>
    <p>{desktop?"While Yomikura is open, minimized or running in the tray. Quitting stops delivery.":"While a Yomikura tab or installed web app is running. A suspended tab may deliver late. No push service is connected."}</p>
    <div className="notice-access">
      <span>{blocked?"Paused for privacy":on?"On for this device":access==="denied"?"Blocked by the system":access==="unavailable"?"Unavailable here":access==="default" && choices.enabled?"Browser permission required":access?"Off for this device":"Checking permission…"}</span>
      {on && <button className="yomi-button yomi-button-secondary" type="button" disabled={busy || blocked} onClick={()=>void test()}>Send test</button>}
      {access==="default" && choices.enabled && !desktop && <button type="button" className="yomi-button yomi-button-secondary" disabled={busy || blocked} onClick={()=>void enable()}>Allow in browser</button>}
      {choices.enabled ? <button className="yomi-button yomi-button-secondary" type="button" onClick={()=>save({enabled:false})}>Turn off</button> :
        <button className="yomi-button yomi-button-primary" type="button" disabled={busy || blocked || !access || access==="denied" || access==="unavailable"} onClick={()=>void enable()}>Enable notifications</button>}
    </div>
    {access==="denied" || access==="unavailable" ? <p>{desktop?"Check Windows Settings → System → Notifications for the installed Yomikura app.":"Use HTTPS or localhost and allow notifications in your browser’s site permissions. Reload after changing permissions."}</p>:
      <p>{desktop?"Windows controls sound and banner visibility.":"You can revoke permission at any time in your browser’s site settings."}</p>}
    {blocked && <p role="status">Notifications are paused while Incognito or the privacy curtain is enabled.</p>}
    {feedback && <p role="status">{feedback}</p>}
    {choices.enabled && <>
      {option("background","Only when away","Suppress automatic notifications when Yomikura has focus.")}
      {option("private","Hide activity details","Show a generic message. Book names, files and server details always stay out of alerts.")}
      {!choices.private && option("artwork","Show cover art","Use a locally available cover for a single book. It may remain in system notification history.")}
      <h3>Notify me about</h3>
      <p>Progress updates are silent and replace each other. {choices.private && "Turn off Hide activity details to see percentages."}</p>
      <div className="notice-topics">
      {(Object.keys(categories) as Category[]).map(k=>option(k,categories[k], k==="chapters" ?
        (mockMode?"Connect a library for new chapters.":"Follows your release filters. Also enables in-app chapter notices.") : undefined))}
      </div>
      <h3>Quiet hours</h3>
      <div className="yomi-preference-grid">
        <label className="yomi-preference-choice">Quiet hours start<input type="time" className="yomi-field" value={clock.quietFrom} onChange={e=>time({quietFrom:e.target.value})}/></label>
        <label className="yomi-preference-choice">Quiet hours end<input type="time" className="yomi-field" value={clock.quietUntil} onChange={e=>time({quietUntil:e.target.value})}/></label>
      </div>
      <p>Both times use your local clock and also apply to chapter notices and badges. Equal times turn the schedule off. Check Activity for updates during quiet hours.</p>
    </>}
  </section>;
}

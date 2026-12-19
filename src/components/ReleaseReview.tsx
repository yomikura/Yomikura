import { useTranslation } from "../hooks/useTranslation";
import {useState,useEffect,useRef} from "react";
import {createPortal} from "react-dom";
import {ArrowRight, Clock3, ChevronDown, Download, ExternalLink, FileText, X} from "lucide-react";
import {APP_VERSION} from "../utils/appVersion";
import {UPDATE_BLOCK_MESSAGES} from "../utils/desktopUpdate";
import {useDesktopAppUpdate} from "../hooks/useDesktopAppUpdate";
import {useModalFocus} from "../hooks/useModalFocus";
import {useSettingsStore} from "../stores/useSettingsStore";
import {highlights} from "../utils/releaseNotice";
import {AppUpdateError} from "./AppUpdateError";
import "./releaseReview.css";

export default function ReleaseReview({close}:{close:()=>void}){
  const {t}=useTranslation();
  const {update,installing,install,progress,block,error,postpone}=useDesktopAppUpdate();
  const [confirmSkip,requestSkip]=useState(false);
  const [unsaved,report]=useState(false);
  const back=()=>confirmSkip?requestSkip(false):close();
  const modal=useModalFocus(true,back);
  const skip=useRef<HTMLButtonElement>(null);
  const cancel=useRef<HTMLButtonElement>(null);
  const closeButton=useRef<HTMLButtonElement>(null);
  const problem=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!installing && (block || error))problem.current?.focus();
  },[installing,block,error]);
  const wasConfirming=useRef(false);
  useEffect(()=>{
    if(installing)closeButton.current?.focus();
    else if(confirmSkip)cancel.current?.focus();
    else if(wasConfirming.current)skip.current?.focus();
    wasConfirming.current=confirmSkip;
  },[confirmSkip,installing]);
  const palette=useSettingsStore(s=>s.colorPalette);
  const companion=useSettingsStore(s=>s.showReadingSpirit);
  if(!update)return null;
  const version=update.version;
  const notes=typeof update.body==="string" ? update.body.slice(0,16384).trim() : "";
  const rows=highlights(notes);
  const later=(kind:"skip"|"tomorrow")=>{
    if(postpone(version,kind))close();
    else report(true);
  };
  const theme=["forest","sakura","moonstone"].includes(palette)?palette:"ember";
  const picture="identity/sanctuary-"+theme+(theme==="ember"?"":"-dark")+".webp";
  const pct=progress?.total?Math.min(100,Math.floor(progress.loaded/progress.total*100)):undefined;
  return createPortal(
    <div className="yomi-dialog-backdrop release-shade" onKeyDown={e=>e.stopPropagation()} onMouseDown={e=>{if(e.target===e.currentTarget)back()}}>
      <div {...modal} role="dialog" aria-modal="true" aria-labelledby="release-title" className="release-review">
        <button ref={closeButton} className="yomi-icon-button release-close" type="button" aria-label={t("offer_close")} onClick={back}><X/></button>
        <div className="release-scroll">
          <header className="release-paint">
            <img className="release-night" src={companion?picture:"identity/journal.webp"} alt=""/>
            <img className="release-day" src={companion?"identity/sanctuary-"+theme+"-day.webp":"identity/first-shelf-day.webp"} alt=""/>
            <div>
              <span>Yomikura · Desktop</span>
              <h2 id="release-title">{t("offer_heading")}</h2>
              <p><bdi>v{APP_VERSION}</bdi> <ArrowRight aria-label="to"/> <strong><bdi>v{version}</bdi></strong></p>
            </div>
          </header>
          <div className="release-copy">
            <h3>{rows.length?t("offer_new"):notes?t("offer_notes"):t("offer_before")}</h3>
            {rows.length>0 && <ul>{rows.map(({title,detail},index)=><li key={index}>
              <span className="release-art" aria-hidden="true"/>
              <div><strong>{title}</strong>{detail && <p>{detail}</p>}</div>
            </li>)}</ul>}
            {notes && (rows.length?<details>
              <summary tabIndex={0}><FileText/>{t("offer_notes")}<ChevronDown/></summary><p className="release-prose">{notes}</p>
            </details>:<p className="release-prose">{notes}</p>)}
            {!notes && <p>{t("offer_empty")}</p>}
            <a href="https://github.com/Yumekaz/Yomikura/releases" target="_blank" rel="noopener noreferrer" className="yomi-text-link">{t("offer_official")} <ExternalLink/></a>
            <p>{t("offer_handoff")}</p>
            {(block || error) && <div ref={problem} tabIndex={-1}>
              {block && <p role="alert">{UPDATE_BLOCK_MESSAGES[block]}</p>}
              {error && <AppUpdateError error={error}/>}
            </div>}
          </div>
        </div>
        <footer>
          {unsaved && <p role="alert">{t("offer_reminder_error")}</p>}
          {installing?<div className="release-progress" role="status">
            <span>{progress?.finished?t("offer_prepare_install"):pct===undefined?t("offer_preparing"):t("update_download_active")+" · "+pct+"%"}</span>
            <progress max={100} value={progress?.finished?undefined:pct} aria-label={t("offer_progress")}/>
          </div>:confirmSkip?<><p role="status">{t("offer_confirm",{version})}</p>
            <button ref={cancel} className="yomi-button yomi-button-secondary" onClick={back}>{t("cancel")}</button>
            <button className="yomi-button yomi-button-primary" onClick={()=>later("skip")}>{t("offer_skip",{version})}</button></>:<>
            <button ref={skip} className="release-skip" onClick={()=>requestSkip(true)}>{t("offer_skip_version")}</button>
            <button className="yomi-button yomi-button-secondary" onClick={()=>later("tomorrow")}><Clock3/>{t("offer_tomorrow")}</button>
            <button className="yomi-button yomi-button-primary" onClick={()=>void install()}><Download/>{t("offer_restart")}</button>
          </>}
        </footer>
      </div>
    </div>,document.querySelector(".yomi-privacy-content")??document.body);
}

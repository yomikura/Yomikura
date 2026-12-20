import {useLayoutEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {Tag,X} from "lucide-react";
import {useTranslation} from "../../hooks/useTranslation";
import {saveLabel,type Label,type Reference} from "./labelStorage";
import {permitted} from "./useLabels";
import "./labels.css";

export function EditLabel({target,existing,auth,close,saved,eligible=true}:{
  target:Reference; existing?:Label; auth:number; eligible?:boolean; close:()=>void; saved:()=>void;
}){
  const {t}=useTranslation();
  const [text,change]=useState(existing?.value??"");
  const [failed,fail]=useState(false);
  const [pending,setPending]=useState(false);
  const active=useRef(false);
  const element=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const writing=useRef(false);
  const canEdit=useRef(eligible);
  useLayoutEffect(()=>{canEdit.current=eligible},[eligible]);
  useLayoutEffect(()=>{
    const dialog=element.current!;
    active.current=true;
    dialog.showModal();
    input.current?.focus();
    return ()=>{active.current=false;dialog.close()};
  },[]);
  async function submit(value:string){
    if(writing.current)return;
    const current=()=>active.current && permitted(target.owner,auth);
    writing.current=true;setPending(true);fail(false);
    try{
      await saveLabel(target,existing?.revision,value,()=>current() && (!value || canEdit.current));
      if(current()){saved();close()}
    }catch{
      if(current()){fail(true);input.current?.focus()}
    }finally{
      writing.current=false;
      if(current())setPending(false);
    }
  }
  return createPortal(<dialog ref={element} className="chapter-label-sheet" aria-modal="true"
    aria-labelledby="label-heading" onCancel={e=>{e.preventDefault();if(!writing.current)close()}}
    onKeyDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
    <form onSubmit={e=>{e.preventDefault();if(text.trim())void submit(text)}}>
      <header><Tag aria-hidden="true"/><h2 id="label-heading">{t("label_title")}</h2>
        <button className="yomi-icon-button" type="button" disabled={pending} aria-label={t("close")} onClick={close}><X/></button>
      </header>
      <bdi>{target.name}</bdi>
      <input className="yomi-field" aria-label={t("label_title")} aria-describedby="label-device" dir="auto"
        autoComplete="off" spellCheck={false} value={text} ref={input} maxLength={160} readOnly={pending}
        onChange={e=>change(e.target.value)}/>
      <p id="label-device">{t("label_hint")}</p>
      {(!eligible || failed) && <p role="alert">{t(eligible?"label_failure":"label_changed")}</p>}
      <footer>
        {existing && <button type="button" className="yomi-text-link" disabled={pending} onClick={()=>void submit("")}>{t("label_remove")}</button>}
        <button type="button" className="yomi-button yomi-button-secondary" disabled={pending} onClick={close}>{t("cancel")}</button>
        <button type="submit" disabled={!eligible || !text.trim() || pending || text.trim()===existing?.value}
          className="yomi-button yomi-button-primary">{t(pending?"wait_panel":"label_save")}</button>
      </footer>
    </form>
  </dialog>,document.querySelector(".yomi-privacy-content")??document.body);
}

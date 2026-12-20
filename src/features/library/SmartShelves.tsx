import type {ChapterFacts} from "./chapterFacts";
import { PaletteLandscape } from "../../components/PaletteLandscape";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { paletteFor } from "../../theme/palettes";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, X } from "lucide-react";
import { useTranslation } from "../../hooks/useTranslation";
import { decodeRules, matchesRule, nameKey, saveRules, validRule, type Rule, type SmartBook } from "./smartRules";
import "./smartShelves.css";

type Props = {
  facts?:ChapterFacts; inspect:(enabled:boolean)=>void; error:boolean; retry:()=>void;
  owner:string; raw:string|null; active:unknown; current:()=>boolean;
  books:SmartBook[]; copies:Map<string,number>; close:()=>void;
  select:(id:string|null)=>void; update:(value:string)=>void; refresh:()=>Promise<void>;
};

export default function SmartShelves({facts,inspect,error,retry,owner,raw,active,current,books,copies,close,select,update,refresh}:Props) {
  const {t}=useTranslation();
  const palette=useSettingsStore(s=>s.colorPalette);
  const [base]=useState(raw);
  const rules=useMemo(()=>decodeRules(base),[base]);
  const initial=rules?.find(r=>r.id===active);
  const [editing,edit]=useState(initial?.id);
  const [name,rename]=useState(initial?.name??"");
  const [min,lower]=useState(initial?.min.toString()??"1");
  const [max,upper]=useState(initial?.max?.toString()??"");
  const [idle,days]=useState(initial?.idle.toString()??"0");
  const [completed,finish]=useState(initial?.completed??false);
  const [device,local]=useState(initial?.device??false);
  const [run,setRun]=useState(initial?.run??false);
  const [gaps,setGaps]=useState(initial?.gaps??false);
  useLayoutEffect(()=>{
    inspect(gaps);
    return ()=>inspect(false);
  },[gaps,inspect]);
  const [removing,remove]=useState(false);
  const [busy,pending]=useState(false);
  const [failure,fail]=useState(false);
  const ref=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const mounted=useRef(false);
  useLayoutEffect(()=>{
    mounted.current=true;
    const node=ref.current!;
    node.showModal();
    input.current?.focus();
    return ()=>{mounted.current=false; node.close()};
  },[]);
  const rule={id:editing??"smart:custom:draft",name:name.trim(),min:Number(min),max:max===""?undefined:Number(max),idle:Number(idle),completed,device,run:run?true as const:undefined,gaps:gaps?true as const:undefined};
  const valid=validRule({...rule,name:"draft"});
  const duplicate=rules?.some(r=>r.id!==editing && nameKey(r.name)===nameKey(rule.name));
  const full=!editing && rules?.length===50;
  const now=Date.now();
  const matches=valid?books.filter(b=>matchesRule(b,rule,copies.get(String(b.id))??0,now,facts)):[];
  function preset(key:"smart_weekend"|"smart_return"|"smart_nearly") {
    rename(t(key)); lower(key==="smart_weekend"?"10":"1");
    upper(key==="smart_nearly"?"3":""); finish(key==="smart_nearly");
    days(key==="smart_return"?"60":"0");local(false);setRun(false);setGaps(false);input.current?.focus();
  }
  function draft(r?:Rule) {
    edit(r?.id);rename(r?.name??"");lower(String(r?.min??1));upper(r?.max?.toString()??"");
    days(String(r?.idle??0));finish(!!r?.completed);local(!!r?.device);setRun(!!r?.run);setGaps(!!r?.gaps);
    remove(false);fail(false);input.current?.focus();
  }
  async function commit() {
    if (!rules || !base || busy || full || base!==raw) return;
    pending(true);
    try {
      const id=editing??"smart:custom:"+Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(36)).join("-");
      const next=removing ? rules.filter(r=>r.id!==id)
        : editing ? rules.map(r=>r.id===id?rule:r) : [...rules,{...rule,id}];
      const value=await saveRules(owner,base,next,()=>mounted.current && current());
      if (!mounted.current || !current()) return;
      update(value);
      if (!removing || active===id) select(removing?null:id);
      close();
    } catch {
      if (mounted.current) { fail(true); pending(false); }
    }
  }
  const removeButton=useRef<HTMLButtonElement>(null);
  const cancel=useRef<HTMLButtonElement>(null);
  const confirming=useRef(false);
  useLayoutEffect(()=>{
    if (removing) cancel.current?.focus();
    else if (confirming.current) removeButton.current?.focus();
    confirming.current=removing;
  },[removing]);
  const conflict = !rules || (!busy && raw!==base) || failure;
  const closeButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{ if(conflict) closeButton.current?.focus(); },[conflict]);
  const dismiss=()=>{
    if (busy) return;
    if (removing && !conflict) return remove(false);
    // A retry may temporarily replace the editor with its loading fallback.
    // Dismiss first so a successful read cannot reopen a cancelled dialog.
    close();
    if (conflict) void refresh();
  };
  const field=(text:string,value:string,change:(value:string)=>void)=><label>{text}
    <input type="number" className="yomi-field" min={0} max={999999} value={value} onChange={e=>change(e.currentTarget.value)}/>
  </label>;
  return createPortal(<dialog ref={ref} className="smart-room" aria-modal="true" aria-labelledby="smart-title"
    onCancel={event=>{event.preventDefault();dismiss()}}>
    <header><h2 id="smart-title">{t("smart_title")}</h2>
      <button type="button" ref={closeButton} className="yomi-icon-button" disabled={busy} onClick={dismiss} aria-label={t("close")}><X/></button>
    </header>
    {conflict || !rules ? <p role="alert">{t(busy?"wait_refresh":"smart_error")}</p> :
    <form onKeyDown={e=>e.stopPropagation()} onSubmit={e=>{e.preventDefault();if(!removing && !duplicate && valid && rule.name)void commit()}}>
      <div className="smart-body">
        <fieldset className="smart-rules" disabled={busy || removing}>
          {!!rules.length && <div className="smart-picks">
            <button type="button" aria-pressed={!editing} onClick={()=>draft()}><Plus/>{t("smart_new")}</button>
            {rules.map(r=><button type="button" key={r.id} aria-pressed={r.id===editing} onClick={()=>draft(r)}><bdi>{r.name}</bdi></button>)}
          </div>}
          {!editing && !full && <div className="smart-picks">
            {(["smart_weekend","smart_return","smart_nearly"] as const).map(key=>
              <button type="button" key={key} onClick={()=>preset(key)}>{t(key)}</button>)}
          </div>}
          {full && <p role="alert">{t("smart_limit")}</p>}
          <label>{t("smart_name")}<input ref={input} className="yomi-field" required maxLength={60} value={name}
            autoComplete="off" onChange={e=>rename(e.target.value)}/></label>
          {duplicate && <p role="alert">{t("smart_duplicate")}</p>}
          <div className="smart-pair">
            {field(t("smart_min"),min,lower)}
            {field(t("smart_max"),max,upper)}
          </div>
          {field(t("smart_idle"),idle,days)}
          <label><input type="checkbox" checked={completed} onChange={e=>finish(e.target.checked)}/>{t("smart_complete")}</label>
          <label><input type="checkbox" checked={device || run} disabled={run} onChange={e=>local(e.target.checked)}/>{t("smart_device")}</label>
          <label><input type="checkbox" checked={run} onChange={e=>setRun(e.target.checked)}/>{t("smart_run")}</label>
          <label><input type="checkbox" checked={gaps} onChange={e=>setGaps(e.target.checked)}/>{t("smart_gaps")}</label>
          {!valid && <p role="alert">{t("smart_invalid")}</p>}
        </fieldset>
        <aside>
          <PaletteLandscape id={paletteFor(palette).id}/>
          {(gaps || run) && error ? <button type="button" className="yomi-text-link" onClick={retry}>{t("wait_chapters_failed")} · {t("retry")}</button> :
          (gaps || run) && !facts ? <strong role="status">{t("wait_books")}</strong> :
          <strong role="status">{t(matches.length===1?"library_shown_one":"library_shown_many",{count:matches.length})}</strong>}
          {gaps && facts && <p>{t("smart_checked",{count:facts.checked,total:books.length})}</p>}
          <p>{t("smart_help")}</p>
          <ol>{matches.slice(0,5).map(b=><li key={b.id}><bdi>{b.title}</bdi></li>)}</ol>
        </aside>
      </div>
      <footer>
        {removing ? <>
          <span role="status">{t("smart_confirm")}</span>
          <button type="button" ref={cancel} className="yomi-button yomi-button-secondary" disabled={busy} onClick={()=>remove(false)}>{t("cancel")}</button>
          <button type="button" className="yomi-button yomi-button-danger" disabled={busy} onClick={()=>void commit()}>{t("smart_remove")}</button>
        </> : <>
          {editing && <button type="button" ref={removeButton} className="yomi-text-link" disabled={busy} onClick={()=>remove(true)}>{t("smart_remove")}</button>}
          <button type="button" className="yomi-button yomi-button-secondary" disabled={busy} onClick={close}>{t("cancel")}</button>
          <button type="submit" className="yomi-button yomi-button-primary" disabled={!valid || !rule.name || duplicate || busy || full}>
            {t(busy?"wait_saving":"smart_save")}
          </button>
        </>}
      </footer>
    </form>}
  </dialog>,document.querySelector(".yomi-privacy-content")??document.body);
}

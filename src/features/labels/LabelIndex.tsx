import {useLayoutEffect,useMemo,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {Pencil,Tag,X} from "lucide-react";
import {useTranslation} from "../../hooks/useTranslation";
import {BookLink} from "../../app/BookNavigation";
import {Waiting} from "../../components/ui/Waiting";
import {useLabels} from "./useLabels";
import {bookKey,type Label} from "./labelStorage";
import {EditLabel} from "./EditLabel";
import "./labels.css";

export default function LabelIndex({owner,books,close}:{
  owner:string; books:readonly {id:number;title:string}[]; close:()=>void;
}){
  const {t,language}=useTranslation();
  const {scope,auth,labels,failed,reload}=useLabels(owner);
  const [editing,edit]=useState<Label>();
  const [detached,includeDetached]=useState(false);
  const [query,search]=useState("");
  const [limit,more]=useState(30);
  const dialog=useRef<HTMLDialogElement>(null);
  const field=useRef<HTMLInputElement>(null);
  const index=useMemo(()=>new Map(books.map(book=>[bookKey({owner,id:book.id,title:book.title}),book])),[books,owner]);
  const needle=query.trim().normalize("NFKC").toLocaleLowerCase(language);
  const hasDetached=labels?.some(label=>!index.has(label.book));
  const results=useMemo(()=>labels?.flatMap(label=>{
    const book=index.get(label.book);
    if(!book && !detached)return [];
    // Only exact matches in the current inventory can open a book. An old
    // reference remains removable even if that edition has disappeared.
    const title:string=book?.title??JSON.parse(label.book)[2];
    return [title,label.name,label.value].some(value=>value.normalize("NFKC").toLocaleLowerCase(language).includes(needle))
      ? [{book,title,label}] : [];
  }).sort((a,b)=>a.title.localeCompare(b.title,language)||a.label.name.localeCompare(b.label.name,language,{numeric:true})),
    [labels,index,needle,language,detached]);
  useLayoutEffect(()=>{
    const element=dialog.current;
    if(!scope || !element)return;
    element.showModal();field.current?.focus();
    return ()=>element.close();
  },[scope]);
  if(!scope)return null;
  return createPortal(<dialog ref={dialog} aria-modal="true" aria-labelledby="labels-heading" className="chapter-label-sheet label-index"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();close()}}>
    <header><Tag aria-hidden="true"/><h2 id="labels-heading">{t("labels_title")}</h2>
      <button type="button" className="yomi-icon-button" aria-label={t("close")} onClick={close}><X/></button>
    </header>
    <input ref={field} className="yomi-field" type="search" dir="auto" autoComplete="off" spellCheck={false}
      aria-label={t("labels_search")} placeholder={t("labels_search")} value={query} onChange={e=>{search(e.target.value);more(30)}}/>
    {hasDetached && <label className="label-detached"><input type="checkbox" checked={detached}
      onChange={e=>includeDetached(e.target.checked)}/>{t("labels_detached")}</label>}
    {editing && <EditLabel key={editing.revision} target={editing} existing={editing} auth={auth}
      close={()=>edit(undefined)} saved={()=>{void reload();requestAnimationFrame(()=>field.current?.focus())}}/>}
    {failed?<p role="alert">{t("labels_error")} <button className="yomi-text-link" onClick={()=>void reload()}>{t("retry")}</button></p>
      :!results?<Waiting message="wait_library" shape="rows"/>
      :!results.length?<p role="status">{t(needle?"chapter_no_filter_matches":"labels_empty")}</p>
      :<>
        <p>{t("labels_hint")}</p>
        <ul>{results.slice(0,limit).map(({label,book,title})=>{
          const contents=<><bdi>{label.value}</bdi><small><bdi>{title}</bdi> · <bdi>{label.name}</bdi></small></>;
          return <li key={label.revision}>
            {book?<BookLink bookId={book.id}>{contents}</BookLink>:<span>{contents}</span>}
            <button className="yomi-icon-button" type="button" data-tooltip={t("label_edit")}
              aria-label={[t("label_edit"),title,label.name].join(" · ")} onClick={()=>edit(label)}><Pencil aria-hidden="true"/></button>
          </li>;
        })}</ul>
        {results.length>limit && <button className="yomi-text-link" onClick={()=>more(limit+30)}>{t("more")}</button>}
      </>}
  </dialog>,document.querySelector(".yomi-privacy-content")??document.body);
}

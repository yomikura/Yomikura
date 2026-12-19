import {PaletteLandscape} from "../../components/PaletteLandscape";
import {paletteFor} from "../../theme/palettes";
import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {useNavigate} from "react-router-dom";
import {BookOpen, ChevronRight, Plus, RotateCcw, X} from "lucide-react";
import {deskTicket} from "./deskTicket";
import {visibilityChannel} from "../../api/suwayomi/historyVisibility";
import {quickOwner} from "../../app/quickDraft";
import {currentAuthRevision} from "../../api/suwayomi/desktopAuth";
import {type ProgressBackend, cachedIdentity, chapterIdentityMatches, progressChapterIdentity} from "../../api/suwayomi/backendIdentity";
import {assertLibrarySession} from "../../api/suwayomi/librarySession";
import {getCachedChapter} from "../../api/suwayomi/offlineCache";
import {getProgressHead,PROGRESS_CHANGED_EVENT} from "../../api/suwayomi/progressStorage";
import {readProgressHistory} from "../../api/suwayomi/progressSync";
import {createGraphqlClient} from "../../api/graphql/client";
import {mergeReadingHistory,type HistoryItem} from "../history/historyModel";
import {useSettingsStore} from "../../stores/useSettingsStore";
import {useTranslation} from "../../hooks/useTranslation";
import {Waiting} from "../../components/ui/Waiting";
import {desk,channel,type Action,type Desk} from "./deskStorage";
import "./readingDesk.css";

type Props={owner:string;auth:number;backend:ProgressBackend;currentBook?:number;close:()=>void};

async function visible(backend:ProgressBackend){
  return mergeReadingHistory([],await readProgressHistory(backend,true),backend.isDemo);
}

async function verify(backend:ProgressBackend,item:HistoryItem,signal:AbortSignal){
  const id=Number(item.id);
  const head=await getProgressHead(backend,id);
  if(!head || head.hideHistory || !head.hasActivity || (head.libraryId??null)!==(backend.libraryId??null) ||
    head.chapter.chapterId!==id || head.chapter.mangaId!==item.mangaId || head.chapter.mangaTitle!==item.manga.title ||
    head.chapter.chapterName!==item.name || head.chapter.chapterNumber!==item.chapterNumber)throw Error();
  const server=backend.serverBaseUrl;
  // Connection status can lag behind a dropped network. A matching saved
  // copy is sufficient to try the reader. Its actual result is checked again.
  if(!backend.isDemo){
    const copy=await getCachedChapter(server,id,false,backend.libraryId);
    if(copy?.pages.length && chapterIdentityMatches(head.chapter,cachedIdentity(copy)))return head.chapter;
  }
  signal.throwIfAborted();
  const sdk=createGraphqlClient(server+"/api/graphql",{libraryId:backend.libraryId??null,signal},backend.isDemo?"demo":"live");
  const {chapter}=await sdk.GetChapter({id});
  if(!chapterIdentityMatches(head.chapter,progressChapterIdentity(chapter)))throw Error();
  if(!backend.isDemo)await assertLibrarySession(server,backend.libraryId);
  return head.chapter;
}

function permitted(owner:string,auth:number) {
  const prefs=useSettingsStore.getState().experience;
  return owner===quickOwner() && auth===currentAuthRevision() && !prefs.incognito && !prefs.privacyCurtain;
}

// Keep the identity alive only for the handoff. Never capture the dialog,
// search term, or other books in a browser history entry.
function entry(owner:string,auth:number,backend:ProgressBackend,expected:Awaited<ReturnType<typeof verify>>){
  return deskTicket(async (actual,offline)=>{
    if(!permitted(owner,auth) || !chapterIdentityMatches(expected,actual) || expected.localPath!==actual.localPath)throw Error();
    if(!backend.isDemo && !offline)await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
    const book=(await visible(backend)).find(b=>b.mangaId===expected.mangaId);
    if(!permitted(owner,auth) || Number(book?.id)!==expected.chapterId || book?.manga.title!==expected.mangaTitle)throw Error();
  });
}

export default function ReadingDesk({owner,backend,auth,currentBook,close}:Props){
  const {t,language}=useTranslation();
  const palette=useSettingsStore(s=>s.colorPalette);
  const focusId=useRef<number>();
  const shared=useRef<BroadcastChannel>();
  const navigate=useNavigate();
  const dialog=useRef<HTMLDialogElement>(null);
  const mounted=useRef(false);
  const job=useRef<AbortController>();
  const generation=useRef(0);
  const [state,display]=useState<{list:Desk;books:HistoryItem[]}>();
  const [error,fail]=useState(false);
  const [pending,wait]=useState(false);
  const [query,search]=useState("");
  const current=()=>mounted.current && permitted(owner,auth);
  const [limit,show]=useState(12);
  async function load(){
    const request=++generation.current;
    try{
      const [list,books]=await Promise.all([desk(owner,current),visible(backend)]);
      if(request===generation.current && current())display({list,books});
    }catch{
      if(request===generation.current && current()){display(undefined);fail(true)}
    }
  }
  useLayoutEffect(()=>{
    mounted.current=true;
    const node=dialog.current!;
    node.showModal();
    return ()=>{mounted.current=false;generation.current++;job.current?.abort();node.close()};
  },[]);
  useEffect(()=>{
    const refresh=()=>void load();
    const privacy=()=>{
      focusId.current=undefined;
      job.current?.abort();
      display(undefined);
      fail(false);
      void load();
    };
    const storage=(e:StorageEvent)=>{if(e.key===visibilityChannel)privacy()};
    let visibility:BroadcastChannel|undefined;
    try{visibility=new BroadcastChannel(visibilityChannel);visibility.onmessage=privacy}catch{ /* storage fallback */ }
    window.addEventListener("storage",storage);
    try{shared.current=new BroadcastChannel(channel);shared.current.onmessage=refresh}catch{ /* refresh on focus */ }
    refresh();
    window.addEventListener("focus",privacy);
    window.addEventListener(PROGRESS_CHANGED_EVENT,refresh);
    return ()=>{
      shared.current?.close();shared.current=undefined;
      visibility?.close();
      window.removeEventListener("storage",storage);
      window.removeEventListener("focus",privacy);
      window.removeEventListener(PROGRESS_CHANGED_EVENT,refresh);
    };
  },[]);
  useLayoutEffect(()=>{
    if(pending || !state)return;
    const id=focusId.current;
    // A concurrent progress refresh can land before the desk read commits.
    // Wait for the old action to leave the DOM before transferring focus.
    if(id!==undefined && document.activeElement?.getAttribute("data-book-action")===String(id))return;
    focusId.current=undefined;
    const node=dialog.current;
    if(node && (id!==undefined || !node.contains(document.activeElement))){
      (node.querySelector<HTMLButtonElement>(`[data-book-action="${id}"]`)??node.querySelector("input")??node.querySelector("button"))?.focus();
    }
  },[state,pending]);
  async function apply(action:Action|HistoryItem){
    if(job.current || !current())return;
    const request=new AbortController();
    const valid=()=>current() && !request.signal.aborted;
    const validBook=async(item:HistoryItem)=>{
      const book=(await visible(backend)).find(b=>b.mangaId===item.mangaId);
      if(!valid() || book?.id!==item.id || book.name!==item.name || book.manga.title!==item.manga.title)throw Error();
    };
    job.current=request;
    wait(true);fail(false);
    try{
      if("kind" in action){
        if(action.kind==="keep"){
          const book=state?.books.find(b=>b.mangaId===action.id);
          if(!book)throw Error();
          await validBook(book);
        }
        await desk(owner,valid,action);
        focusId.current=action.kind==="forget"?undefined:action.id;
        shared.current?.postMessage(null);
        await load();
      }else{
        if(action.mangaId===currentBook){close();return}
        const expected=await verify(backend,action,AbortSignal.any([request.signal,AbortSignal.timeout(15000)]));
        await validBook(action);
        if(valid()){close();navigate("/reader/"+action.id,{state:entry(owner,auth,backend,expected)})}
      }
    }catch{
      focusId.current=undefined;
      if(valid()){fail(true);await load()}
    }finally{job.current=undefined;if(current())wait(false)}
  }
  const click=(action:Action|HistoryItem)=>()=>void apply(action);
  const books=state?.books??[];
  const index=new Map(books.map(book=>[book.mangaId,book]));
  const rows=(ids:number[])=>ids.flatMap(id=>index.get(id)??[]);
  const open=rows(state?.list.open??[]);
  const recent=rows(state?.list.closed??[]);
  const kept=new Set([...open,...recent]);
  const available=books.filter(b=>!kept.has(b));
  const matches=available.filter(b=>b.manga.title.toLocaleLowerCase(language).includes(query.trim().toLocaleLowerCase(language)));
  const rest=matches.slice(0,limit);
  const wide=available.length>0 && books.length>4;
  const group=(items:HistoryItem[],kind:"open"|"closed"|"history")=>items.map(book=>{
    const action=kind==="open"?"close":"keep";
    const label=t(kind==="open"?"desk_close":kind==="closed"?"desk_reopen":"desk_keep");
    const Icon=kind==="open"?X:kind==="closed"?RotateCcw:Plus;
    return <li key={book.mangaId}>
      <button className="desk-book" type="button" onClick={click(book)} aria-disabled={pending}>
        <span><bdi>{book.manga.title}</bdi><small><bdi>{book.name}</bdi> · {t("page_number",{page:(book.lastPageRead+1).toLocaleString(language)})}</small></span>
        {currentBook===book.mangaId?<BookOpen aria-hidden="true"/>:<ChevronRight aria-hidden="true"/>}
      </button>
      <button className="yomi-icon-button" type="button" data-tooltip={label}
        data-book-action={book.mangaId} aria-label={label+" · "+book.manga.title} aria-disabled={pending} onClick={click({kind:action,id:book.mangaId})}>
        <Icon aria-hidden="true"/>
      </button>
    </li>;
  });
  return <dialog className="reading-desk" data-wide={wide} ref={dialog} aria-modal="true" aria-labelledby="desk-title"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();close()}}>
    <header><div><small>{t("desk_device")}</small><h2 id="desk-title">{t("desk_title")}</h2></div>
      <button type="button" className="yomi-icon-button" onClick={close} aria-label={t("close")}><X/></button>
    </header>
    {error && <p role="alert">{t("desk_error")} <button type="button" className="yomi-text-link" onClick={()=>{fail(false);void load()}}>{t("retry")}</button></p>}
    {!state && !error && <Waiting message="wait_library" shape="rows"/>}
    {pending && <Waiting message="wait_panel"/>}
    {state && <div className="desk-body">
      <section>
        <PaletteLandscape id={paletteFor(palette).id}/>
        {books.length>0 && <h3>{t("desk_open")} · {open.length.toLocaleString(language)}</h3>}
        {(open.length>0 || available.length>0 || !books.length) && (open.length ? <ul>{group(open,"open")}</ul> : <p>{t(available.length?"desk_hint":"desk_empty")}</p>)}
        {recent.length>0 && <>
          <h3>{t("desk_recent")}</h3>
          <ul>{group(recent,"closed")}</ul>
          <button className="yomi-text-link" type="button" aria-disabled={pending} onClick={click({kind:"forget"})}>{t("desk_forget")}</button>
        </>}
      </section>
      {available.length>0 && <section>
        <h3>{t("history")}</h3>
        {(available.length>4 || !!query) && <input type="search" className="yomi-field" value={query} aria-label={t("search_history")}
          placeholder={t("search_history")} onChange={e=>{search(e.target.value);show(12)}}/>}
        <ul>{group(rest,"history")}</ul>
        {matches.length>limit && <button type="button" className="yomi-text-link" onClick={()=>show(limit+12)}>{t("more")}</button>}
        {!rest.length && <p>{t("history_no_matches")}</p>}
      </section>}
    </div>}
  </dialog>;
}

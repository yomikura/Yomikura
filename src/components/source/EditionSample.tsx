import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useTranslation } from "../../hooks/useTranslation";
import { Waiting } from "../ui/Waiting";
import { createGraphqlClient } from "../../api/graphql/client";
import { currentAuthRevision, libraryFetch } from "../../api/suwayomi/desktopAuth";
import { assertLibrarySession } from "../../api/suwayomi/librarySession";
import { isSelectedLibrary } from "../../api/suwayomi/libraryUpdateState";
import { buildSuwayomiPageUrl } from "../../api/suwayomi/pageUrls";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { chapterSearch } from "../../features/manga/chapterPolicy";
import { formatChapterDate, parseChapterTimestamp } from "../../features/manga/chapterDate";
import type { MigrationReview, MigrationTitle } from "./mangaMigration";
import "./editionSample.css";

type Chapter = MigrationTitle["chapters"][number];
type Props = {review:MigrationReview; close:()=>void};

function timestamp(chapter:Chapter) {
  const value=parseChapterTimestamp(String(chapter.uploadDate)) ?? 0;
  return value>0 && value<=8640000000000000 ? value : 0;
}

function details(chapter:Chapter) {
  return [chapter.scanlator, timestamp(chapter) && formatChapterDate(String(chapter.uploadDate))].filter(Boolean).join(" · ");
}

// The normal chapter-opening API can pull KOReader state. This view only
// asks the current server for one already-addressable image, on demand.
async function sample(review:MigrationReview, chapter:Chapter, index:number, signal:AbortSignal) {
  const {backend,target}=review;
  const server=backend.serverBaseUrl;
  const check=()=>{
    signal.throwIfAborted();
    const state=useSettingsStore.getState();
    if (!backend.libraryId || backend.isDemo || !isSelectedLibrary(backend) ||
      review.profile!==state.activeProfileId || currentAuthRevision()!==review.auth ||
      state.connectionStatus!=="connected" || state.experience.incognito) throw Error();
  };
  check();
  if (!Number.isSafeInteger(chapter.pageCount) || !chapter.url || !target.url ||
      !Number.isSafeInteger(index) || index<0 || index>=Math.min(chapter.pageCount,3) ||
      !Number.isSafeInteger(chapter.sourceOrder) || chapter.sourceOrder<0 ||
      target.chapters.filter(c=>c.sourceOrder===chapter.sourceOrder).length!==1) throw Error();
  const sdk=createGraphqlClient(server+"/api/graphql",{signal,libraryId:backend.libraryId},"live");
  const verify=async()=>{
    await assertLibrarySession(server,backend.libraryId);
    check();
    const {chapters}=await sdk.GetSampleEdition({mangaId:target.id,sourceOrder:chapter.sourceOrder});
    if (chapters.totalCount!==1 || chapters.nodes.length!==1) throw Error();
    const fresh=chapters.nodes[0];
    if(fresh.id!==chapter.id || fresh.mangaId!==target.id || fresh.manga.id!==target.id ||
       fresh.manga.title!==target.title || fresh.manga.url!==target.url ||
       String(fresh.manga.sourceId)!==String(target.sourceId) || fresh.url!==chapter.url ||
       fresh.sourceOrder!==chapter.sourceOrder || fresh.chapterNumber!==chapter.chapterNumber ||
       fresh.name!==chapter.name || fresh.scanlator!==chapter.scanlator || fresh.pageCount!==chapter.pageCount) throw Error();
    check();
  };
  await verify();
  const url=buildSuwayomiPageUrl({serverBaseUrl:server,mangaId:target.id,chapterSourceOrder:chapter.sourceOrder,pageIndex:index});
  const response=await libraryFetch(url,{signal,cache:"no-store",redirect:"error"});
  if(!response.ok || !response.headers.get("content-type")?.startsWith("image/"))throw Error();
  const blob=await response.blob();
  if(!blob.size)throw Error();
  await verify();
  return blob;
}

function SamplePage({review,chapter,index}:{review:MigrationReview;chapter:Chapter;index:number}) {
  const {t}=useTranslation();
  const [url,setUrl]=useState("");
  const [failed,fail]=useState(false);
  const [loaded,ready]=useState(false);
  useEffect(()=>{
    const request=new AbortController();
    let objectUrl:string|undefined;
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(20000)]);
    sample(review,chapter,index,signal).then(blob=>{
      if(request.signal.aborted)return;
      objectUrl=URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(()=>{if(!request.signal.aborted)fail(true)});
    return ()=>{request.abort();if(objectUrl)URL.revokeObjectURL(objectUrl)};
  },[review,chapter,index]);
  if(failed)return <p role="alert">{t("sample_unavailable")}</p>;
  return <>
    {!loaded && <Waiting message="wait_pages"/>}
    {url && <img alt={t("page_number",{page:index+1})} src={url} onLoad={()=>ready(true)} onError={()=>fail(true)}/>}
  </>;
}

export default function EditionSample({review,close}:Props) {
  const {t}=useTranslation();
  const dialog=useRef<HTMLDialogElement>(null);
  const [query,search]=useState("");
  const [limit,show]=useState(40);
  const [position,choose]=useState<{chapter:Chapter;index:number}>();
  const privateMode=useSettingsStore(s=>s.experience.incognito || s.connectionStatus!=="connected");
  useLayoutEffect(()=>{if(privateMode) choose(undefined)},[privateMode]);
  const chapters=useMemo(()=>[...review.target.chapters].sort((a,b)=>b.sourceOrder-a.sourceOrder),[review]);
  const matches=useMemo(()=>chapters.filter(chapterSearch(query)),[chapters,query]);
  const focus=useRef<HTMLInputElement>(null);
  useLayoutEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    focus.current?.focus({preventScroll:true});
    return ()=>node.close();
  },[]);
  const selection=position?.chapter;
  const canLoad=!!review.backend.libraryId && !privateMode && !review.backend.isDemo;
  return <dialog ref={dialog} className="edition-sample" aria-labelledby="edition-sample-title"
    onKeyDown={event=>event.stopPropagation()} onCancel={e=>{e.preventDefault();close()}}>
    <header>
      <div><small>{t("edition_target")}</small><h3 id="edition-sample-title"><bdi>{review.target.title}</bdi></h3></div>
      <button type="button" className="yomi-icon-button" aria-label={t("close")} onClick={close}><X/></button>
    </header>
    <div className="sample-columns">
      <section>
        <input ref={focus} type="search" className="yomi-field" aria-label={t("search_chapters")}
          placeholder={t("search_chapters")+" · #80"} value={query}
          onChange={e=>{search(e.target.value);show(40);choose(undefined)}}/>
        <div className="sample-list" key={query}>
          {matches.slice(0,limit).map(ch=><button type="button" key={ch.id} aria-pressed={ch.id===selection?.id}
            onClick={()=>choose({chapter:ch,index:0})}>
            <bdi>{ch.name}</bdi><small>{details(ch)}</small>
          </button>)}
          {matches.length>limit && <button type="button" onClick={()=>show(limit+40)}>{t("more")}</button>}
          {!matches.length && <p role="status">{t("chapter_no_filter_matches")}</p>}
        </div>
      </section>
      <section className="sample-art" aria-label={t("reader_page_previews")}>
        {position && canLoad && position.chapter.pageCount>0 ? <>
          <div className="sample-canvas" tabIndex={0} role="region" aria-label={position.chapter.name} key={position.chapter.id+":"+position.index}>
            <SamplePage review={review} {...position}/>
          </div>
          <footer>
            <button type="button" className="yomi-icon-button" aria-label={t("reader_previous_short")} disabled={!position.index}
              onClick={()=>choose({...position,index:position.index-1})}><ChevronLeft/></button>
            <span role="status">{t("page_number",{page:position.index+1})} / {Math.min(position.chapter.pageCount,3)}</span>
            <button type="button" className="yomi-icon-button" aria-label={t("reader_next_short")} disabled={position.index+1>=Math.min(position.chapter.pageCount,3)}
              onClick={()=>choose({...position,index:position.index+1})}><ChevronRight/></button>
          </footer>
        </> : <div className="sample-canvas"><BookOpen aria-hidden="true"/>
          <p role="status">{t(position || !canLoad ? "sample_unavailable":"sample_intro")}</p></div>}
      </section>
    </div>
  </dialog>;
}

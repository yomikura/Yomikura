import {getProgressHead} from "../../api/suwayomi/progressStorage";
import {saveProgressIntent} from "../../api/suwayomi/progressSync";
import {chapterIdentityMatches} from "../../api/suwayomi/backendIdentity";
import {movedChapters} from "./readerProgress";
import {readVerifiedDownloadPage} from "../../api/suwayomi/downloadCheckpoint";
import {LIBRARY_RESTORE_EVENT,pendingLibraryRestore,RESTORE_STORAGE_KEY} from "../../api/suwayomi/restoreIdentity";
import {invoke} from "@tauri-apps/api/core";
import {createGraphqlClient} from "../../api/graphql/client";
import {currentAuthRevision,libraryFetch,subscribeDesktopAuth} from "../../api/suwayomi/desktopAuth";
import {assertLibrarySession,LIBRARY_SESSION_EVENT} from "../../api/suwayomi/librarySession";
import {getCachedChapter} from "../../api/suwayomi/offlineCache";
import {buildSuwayomiPageUrl} from "../../api/suwayomi/pageUrls";
import {validatePageBlob} from "../../api/suwayomi/validatePageBlob";
import {useSettingsStore} from "../../stores/useSettingsStore";
import type {useTranslation} from "../../hooks/useTranslation";
import {assertExportBackend,type ExportBackend} from "./readerExport";
import type {ReaderChapter} from "./readerChapter";

// The auxiliary window can request a page number, never an endpoint, a
// filename or a credential. Resolve it in the original authenticated reader.
async function pageBlob(book:ReaderChapter, backend:ExportBackend, index:number, signal:AbortSignal){
  const {serverBaseUrl:server,libraryId}=backend;
  const current=()=>assertExportBackend(backend,signal);
  current();
  if(backend.isDemo){
    const url=new URL(book.pages[index],document.baseURI);
    if(url.origin!==location.origin || !url.pathname.startsWith(new URL("demo/",document.baseURI).pathname))throw Error();
    const result=await fetch(url,{signal,redirect:"error"});
    if(!result.ok)throw Error();
    return result.blob();
  }
  if(!libraryId)throw Error();
  // Never substitute a saved translation for a live one, or move from an
  // older device copy to a repaired one halfway through the reference.
  const copy=book.referenceCopy;
  if(copy){
    const url=copy.cachedUrls[index], proof=copy.downloadCheckpoint?.pages[index];
    if(!url || !Number.isSafeInteger(copy.cachedAt) ||
      (copy.downloadCheckpoint && proof?.url!==url))throw Error();
    const verifyCopy=async()=>{
      const cached=await getCachedChapter(server,book.id,false,libraryId);
      current();
      const check=cached?.downloadCheckpoint?.pages[index];
      if(!cached || cached.cachedAt!==copy.cachedAt || cached.mangaId!==book.mangaId ||
        cached.mangaTitle!==book.mangaTitle || cached.name!==book.name ||
        cached.chapterNumber!==book.chapterNumber || cached.sourceOrder!==book.sourceOrder ||
        cached.localPath!==book.localPath || (cached.scanlator??null)!==(book.editionGroup??null) ||
        String(cached.uploadDate??"")!==String(book.uploadDate??"") ||
        cached.pageCount!==book.pages.length || cached.pages.length!==book.pages.length ||
        cached.cachedUrls.length!==copy.cachedUrls.length ||
        cached.pages.some((p,i)=>p!==book.pages[i] || cached.cachedUrls[i]!==copy.cachedUrls[i]) ||
        cached.downloadCheckpoint?.manifest!==copy.downloadCheckpoint?.manifest ||
        check?.url!==proof?.url || check?.size!==proof?.size || check?.checksum!==proof?.checksum)throw Error();
    };
    await verifyCopy();
    const cache=await caches.open("yomikura-page-cache");
    const blob=proof?await readVerifiedDownloadPage(cache,proof):await (await cache.match(url))?.blob();
    if(!blob)throw Error();
    await verifyCopy();
    return blob;
  }
  const sdk=createGraphqlClient(server+"/api/graphql",{libraryId,signal},"live");
  const verify=async()=>{
    current();
    await assertLibrarySession(server,libraryId);
    current();
    const {chapters}=await sdk.GetSampleEdition({mangaId:book.mangaId,sourceOrder:book.sourceOrder});
    const row=chapters.nodes[0];
    if(chapters.totalCount!==1 || chapters.nodes.length!==1 || row.id!==book.id ||
      row.name!==book.name || row.mangaId!==book.mangaId || row.manga.id!==book.mangaId ||
      row.manga.title!==book.mangaTitle || row.chapterNumber!==book.chapterNumber ||
      row.sourceOrder!==book.sourceOrder || row.pageCount!==book.pages.length ||
      (row.scanlator??null)!==(book.editionGroup??null) || !book.editionUrl || row.url!==book.editionUrl || String(row.manga.sourceId)!==book.editionSource)throw Error();
    current();
  };
  await verify();
  const url=buildSuwayomiPageUrl({serverBaseUrl:server,mangaId:book.mangaId,chapterSourceOrder:book.sourceOrder,pageIndex:index});
  const result=await libraryFetch(url,{signal,cache:"no-store",redirect:"error"});
  if(!result.ok)throw Error();
  const image=await result.blob();
  await verify();
  return image;
}

export async function openReference(book:ReaderChapter,backend:ExportBackend,start:number,rtl:boolean,
  copy:ReturnType<typeof useTranslation>,opening:AbortSignal,reportLoss:()=>void,move?:()=>boolean){
  // The child receives no authority over chapter IDs, read flags or destinations.
  // Capture the main reader's version before opening the native window.
  const original=move ? await getProgressHead(backend,book.id) : undefined;
  const chapter={chapterId:book.id,chapterName:book.name,chapterNumber:book.chapterNumber,
    mangaId:book.mangaId,mangaTitle:book.mangaTitle,pageCount:book.pages.length,
    sourceOrder:book.sourceOrder,localPath:book.localPath};
  if(move && (movedChapters.has(book.id) || !original || original.epoch!==book.progressEpoch ||
    original.libraryId!==backend.libraryId || !chapterIdentityMatches(chapter,original.chapter)))throw Error();
  let sequence=original?.sequence;
  // stripRevision tracks external changes without advancing on ordinary
  // sync acknowledgements. Each new local head resets that counter.
  let revision=original?.stripRevision??0;
  let unsaved=false;
  const {exportProfile:_,...target}=backend;
  const {t,language}=copy;
  const auth=currentAuthRevision();
  const ticket=crypto.randomUUID();
  const bus=new BroadcastChannel("yomikura-reference-"+ticket);
  const total=book.pages.length;
  const lifetime=new AbortController();
  let closed=false,ready=false,created=false,listening=false,request:AbortController|undefined;
  let transferred=false,draining=false,stale=false;
  let saving=Promise.resolve();
  let delivered:{index:number;seq:number;receipt:string}|undefined;
  const failures=new Set<number>();
  let resolve!:()=>void,reject!:()=>void;
  const handshake=new Promise<void>((ok,fail)=>{resolve=ok;reject=fail});
  const timeout=window.setTimeout(()=>close(),15000);
  function close(destroy=true){
    if(closed)return;
    closed=true;
    if(movedChapters.get(book.id)===takeBack)movedChapters.delete(book.id);
    window.clearTimeout(timeout);
    lifetime.abort();
    request?.abort();
    unsubscribe();unwatch();
    window.removeEventListener("pagehide",retire);
    window.removeEventListener("storage",changed);
    window.removeEventListener(LIBRARY_SESSION_EVENT,retire);
    window.removeEventListener(LIBRARY_RESTORE_EVENT,retire);
    window.removeEventListener("yomikura-reference-closed",nativeClosed);
    opening.removeEventListener("abort",retire);
    bus.postMessage({type:"end"});
    bus.close();
    if(destroy)void invoke("close_reference",{ticket}).catch(()=>{});
    if(!ready || move && !transferred)reject();
  }
  // Ordinary close drains already displayed pages. Privacy and restore
  // events still revoke the session immediately, even during that drain.
  async function takeBack(destroy=true){
    draining=true;
    request?.abort();
    await saving;
    if(unsaved && current())reportLoss();
    close(destroy);
  }
  function retire(){close()}
  function nativeClosed(event:Event){
    if((event as CustomEvent).detail===ticket)void takeBack(false);
  }
  function changed(event:StorageEvent){
    if(!event.key || ["yomikura-library-sessions-v1","yomikura-settings",RESTORE_STORAGE_KEY].includes(event.key))close();
  }
  function current(){
    const s=useSettingsStore.getState();
    if(closed || s.experience.incognito || s.experience.privacyCurtain || currentAuthRevision()!==auth)return false;
    try{
      assertExportBackend(backend,lifetime.signal);
      return backend.isDemo || (!!backend.libraryId && !pendingLibraryRestore(backend.serverBaseUrl));
    }catch{return false}
  }
  const unsubscribe=useSettingsStore.subscribe(()=>{if(!current())close()});
  const unwatch=subscribeDesktopAuth(retire);
  window.addEventListener("pagehide",retire);
  window.addEventListener("storage",changed);
  window.addEventListener(LIBRARY_SESSION_EVENT,retire);
  window.addEventListener(LIBRARY_RESTORE_EVENT,retire);
  window.addEventListener("yomikura-reference-closed",nativeClosed);
  opening.addEventListener("abort",retire);
  function finishOpening(){
    window.clearTimeout(timeout);
    opening.removeEventListener("abort",retire);
    resolve();
  }
  function record(index:number,seq:number){
    const complete=index===total-1 && !failures.size;
    const remove=complete && useSettingsStore.getState().autoDeleteReadChapters;
    saving=saving.then(async()=>{
      if(!current() || stale)return;
      const result=await saveProgressIntent(target,{
        kind:"reading",chapter,libraryId:book.progressLibraryId,epoch:book.progressEpoch,
        baseline:book.progressBaseline,expectedSequence:sequence,
        patch:{lastPageRead:index,isRead:book.isRead || complete},
        deleteAfterAck:remove && useSettingsStore.getState().autoDeleteReadChapters,
      },head=>current() && movedChapters.get(book.id)===takeBack && !!head &&
        head.sequence===sequence && (head.stripRevision??0)===revision);
      if(!current())return;
      unsaved=!result.accepted;
      if(!result.accepted)stale=true;
      else {
        sequence=result.head.sequence;
        revision=result.head.stripRevision??0;
      }
      bus.postMessage({type:stale?"conflict":"saved",seq});
    }).catch(()=>{
      unsaved=true;
      if(current())bus.postMessage({type:"unsaved",seq});
    });
  }
  function connect(){
      if(!created || !listening || ready || closed)return;
      if(!current()){close();return}
      ready=true;
      if(!move)finishOpening();
      const css=getComputedStyle(document.documentElement);
      bus.postMessage({type:"start",moving:!!move,total,start,rtl,language,title:book.mangaTitle,chapter:book.name,
        accent:css.getPropertyValue("--room-accent"),light:document.documentElement.classList.contains("light-theme"),
        labels:[t("reference_hint"),t("reader_previous_page"),t("reader_next_page"),t("reader_zoom_out"),
          t("reader_zoom_in"),t("fit_page"),t("turn_full"),t("reader_opening_page"),t("reader_open_page_failed"),t("retry"),t("close"),t("reader_page_previews"),
          t("reader_moved"),t("wait_saving"),t("reader_saved_here"),t("reader_progress_failed"),t("reader_move_changed")]});
  }
  bus.onmessage=async({data})=>{
    if(!current()){close();return}
    if(draining)return;
    if(data==="close" || data==="closed"){void takeBack();return}
    if(data==="ready"){listening=true;connect();return}
    const index=data?.index;
    if(!ready || !Number.isInteger(index) || index<0 || index>=total || !Number.isSafeInteger(data?.seq))return;
    if(data.type==="shown" || data.type==="decode-failed"){
      if(!move || !delivered || delivered.seq!==data.seq || delivered.index!==index || delivered.receipt!==data.receipt)return;
      delivered=undefined;
      if(data.type==="decode-failed"){
        if(!transferred)close();
        else failures.add(index);
        return;
      }
      failures.delete(index);
      if(!transferred){
        if(index!==start-1 || movedChapters.has(book.id) || !move()){close();return}
        transferred=true;
        movedChapters.set(book.id,takeBack);
        finishOpening();
        bus.postMessage({type:"transferred"});
      }else if(!stale)record(index,data.seq);
      return;
    }
    if(data.type!==undefined || move && !transferred && index!==start-1)return;
    delivered=undefined;
    request?.abort();
    const task=request=new AbortController();
    const signal=AbortSignal.any([task.signal,AbortSignal.timeout(30000)]);
    try{
      const blob=await pageBlob(book,backend,index,signal);
      await validatePageBlob(blob,signal);
      if(!current()){close();return}
      if(request===task && !draining){
        delivered={index,seq:data.seq,receipt:crypto.randomUUID()};
        bus.postMessage({type:"image",...delivered,blob});
      }
    }catch{
      if(!current()){close();return}
      if(request===task && !draining){
        if(move && !transferred){close();return}
        failures.add(index);
        bus.postMessage({type:"error",seq:data.seq});
      }
    }
  };
  if(opening.aborted || !current() || !Number.isSafeInteger(start) || start<1 || start>total){close();return handshake}
  void invoke("open_reference",{ticket}).then(()=>{
    if(closed)void invoke("close_reference",{ticket}).catch(()=>{});
    else {created=true;connect()}
  },retire);
  return handshake;
}

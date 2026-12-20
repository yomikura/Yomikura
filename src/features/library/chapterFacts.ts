import type {GetMangaDetailsQuery} from "../../api/graphql/generated/graphql";
import type {ProgressBackend} from "../../api/suwayomi/backendIdentity";
import type {CachedChapter} from "../../api/suwayomi/offlineCache";
import {metadataScope, openLibraryMetadata} from "../../api/suwayomi/libraryMetadata";
import {chapterSection, countPossibleMissingChapters} from "../manga/chapterPolicy";
import {matchingCopies} from "./ReadingAvailability";
import type {SmartBook} from "./smartRules";

export type ChapterFacts = {runs:Set<number>; gaps:Set<number>; checked:number};

export function hasRun(rows:CachedChapter[]) {
  const byOrder=new Map<number,CachedChapter|null>();
  for(const row of rows){
    if(!Number.isSafeInteger(row.sourceOrder))continue;
    const valid=Number.isSafeInteger(row.id) && row.id>0 && typeof row.name==="string" && row.name.trim() &&
      Number.isSafeInteger(row.chapterNumber) && row.chapterNumber>=1 &&
      (row.scanlator==null || typeof row.scanlator==="string") &&
      Array.isArray(row.pages) && row.pages.length===row.pageCount;
    byOrder.set(row.sourceOrder,valid && !byOrder.has(row.sourceOrder)?row:null);
  }
  for(const a of byOrder.values()){
    if(!a)continue;
    const b=byOrder.get(a.sourceOrder+1);
    if(b && a.id!==b.id && b.chapterNumber===a.chapterNumber+1 &&
      (a.scanlator??"")===(b.scanlator??"") && chapterSection(a.name)===chapterSection(b.name))return true;
  }
  return false;
}

// Use the full list from Book Details, never the subset left by a filter.
// A changed edition, stale count or malformed row leaves this title unchecked.
export function possibleGap(book:SmartBook, manga:GetMangaDetailsQuery["manga"]) {
  const rows=manga?.chapters?.nodes;
  if(!manga || manga.id!==book.id || manga.title!==book.title || book.sourceId==null ||
    String(manga.sourceId)!==String(book.sourceId) || !Array.isArray(rows) ||
    rows.length!==book.chapters?.totalCount ||
    rows.some(c=>!c || !Number.isSafeInteger(c.id) || !Number.isSafeInteger(c.sourceOrder) ||
      !Number.isFinite(c.chapterNumber) || typeof c.name!=="string" || !c.name.trim()) ||
    new Set(rows.map(c=>c.id)).size!==rows.length ||
    new Set(rows.map(c=>c.sourceOrder)).size!==rows.length)return;
  return countPossibleMissingChapters(rows)>0;
}

export async function chapterFacts(backend:ProgressBackend, books:SmartBook[], copies:CachedChapter[],
  checkGaps:boolean, signal:AbortSignal):Promise<ChapterFacts>{
  const facts:ChapterFacts={runs:new Set(),gaps:new Set(),checked:0};
  const titles=new Map(books.map(book=>[Number(book.id),book]));
  const groups=new Map<number,CachedChapter[]>();
  for(const row of copies){
    const group=groups.get(row.mangaId)??[];
    group.push(row);
    groups.set(row.mangaId,group);
  }
  for(const [mangaId,group] of groups){
    const book=titles.get(mangaId);
    if(book && group.length>1 && hasRun(matchingCopies({backend,mangaId,title:book.title,copies:group})))facts.runs.add(mangaId);
  }
  if(!checkGaps)return facts;
  if(backend.isDemo){
    // Each demo book has just one chapter.
    facts.checked=books.length;
    return facts;
  }
  const scope=backend.libraryId && metadataScope(backend.serverBaseUrl,backend.libraryId);
  if(!scope)throw Error("No library");
  const db=await openLibraryMetadata();
  try{
    signal.throwIfAborted();
    // Walk only this library's snapshots, one at a time. Do not load the
    // entire chapter catalogue into memory or issue a request per title.
    const prefix=JSON.stringify([scope,"manga:"]).slice(0,-2);
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction("snapshots");
      const cursor=tx.objectStore("snapshots").openCursor(IDBKeyRange.bound(prefix,prefix+"\uffff"));
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error??Error("Interrupted"));
      cursor.onsuccess=()=>{
        if(signal.aborted){tx.abort();return}
        const result=cursor.result;
        if(!result)return;
        const manga=result.value?.value?.manga;
        const book=titles.get(manga?.id);
        if(book && result.key===JSON.stringify([scope,"manga:"+book.id])){
          const gap=possibleGap(book,manga);
          if(gap!==undefined)facts.checked++;
          if(gap)facts.gaps.add(manga.id);
        }
        result.continue();
      };
    });
    return facts;
  }finally{db.close()}
}

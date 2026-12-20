import {openDeviceDatabase} from "../../api/suwayomi/deviceDatabase";

export type LabelBook={owner:string; id:number; title:string};
export type LabelChapter={id:number; name?:string; chapterNumber:number; scanlator?:string|null};
export type Reference={owner:string; book:string; key:string; name:string; chapter:number};
export type Label=Reference & {value:string; revision:string};
export const labelChannel="yomikura-chapter-labels";

export function bookKey(book:LabelBook){
  return JSON.stringify([book.owner,book.id,book.title]);
}

export function reference(book:LabelBook, chapter:LabelChapter):Reference {
  const name=chapter.name??"";
  const key=JSON.stringify([chapter.id,name,chapter.chapterNumber,chapter.scanlator??""]);
  return {owner:book.owner,book:bookKey(book),key,name,chapter:chapter.id};
}

function valid(item:Label,owner:string){
  if(!item || item.owner!==owner || typeof item.book!=="string" || typeof item.key!=="string" ||
    typeof item.name!=="string" || typeof item.value!=="string" || !item.value.trim() || item.value.length>160 ||
    typeof item.revision!=="string" || !item.revision || !Number.isSafeInteger(item.chapter) ||
    Object.keys(item).length!==7)return false;
  try{
    const [scope,id,title]=JSON.parse(item.book);
    const [chapter,name,chapterNumber,scanlator]=JSON.parse(item.key);
    if(scope!==owner || !Number.isSafeInteger(id) || id<=0 || typeof title!=="string" || !title ||
      chapter!==item.chapter || chapter<=0 || name!==item.name || !Number.isFinite(chapterNumber) || typeof scanlator!=="string")return false;
    const ref=reference({owner,id,title},{id:chapter,name,chapterNumber,scanlator});
    return ref.book===item.book && ref.key===item.key;
  }catch{return false}
}

function database(){
  return openDeviceDatabase(labelChannel,1,db=>{
    const store=db.createObjectStore("labels",{keyPath:["book","key"]});
    store.createIndex("owner","owner");
    store.createIndex("book","book");
  });
}

export async function readLabels(owner:string,book?:LabelBook){
  if(!owner || book && owner!==book.owner)throw Error();
  const db=await database();
  try{
    return await new Promise<Label[]>((resolve,reject)=>{
      const tx=db.transaction("labels","readonly");
      const req=tx.objectStore("labels").index(book?"book":"owner").getAll(book?bookKey(book):owner);
      tx.onabort=()=>reject(tx.error??Error());
      tx.oncomplete=()=>req.result.every(row=>valid(row,owner))?resolve(req.result):reject(Error());
    });
  }finally{db.close()}
}

// Edits never touch progress, the bookmark flag, or server notes. The
// comparison and write share one transaction even on browsers without locks.
export async function saveLabel(ref:Reference,revision:string|undefined,value:string,current:()=>boolean){
  if(!ref.owner || !current() || value.length>160 || (value!=="" && !value.trim()))throw Error();
  const db=await database();
  try{
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction("labels","readwrite");
      const store=tx.objectStore("labels");
      const key=[ref.book,ref.key];
      const req=store.get(key);
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error??Error());
      req.onsuccess=()=>{
        try{
          const old:Label|undefined=req.result;
          const next={...ref,value:value.trim(),revision:Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-")};
          if(!current() || old?.revision!==revision || (old!==undefined && !valid(old,ref.owner)))throw Error();
          if(!next.value){
            if(!old || old.owner!==ref.owner || old.chapter!==ref.chapter || old.name!==ref.name)throw Error();
            store.delete(key);
          }else{
            if(!valid(next,ref.owner))throw Error();
            store.put(next);
          }
        }catch{tx.abort()}
      };
    });
    try{
      const channel=new BroadcastChannel(labelChannel);
      channel.postMessage(null);
      channel.close();
    }catch{ /* refresh on focus */ }
  }finally{db.close()}
}

import {invoke} from "@tauri-apps/api/core";
import type {ProgressBackend} from "./backendIdentity";
import {currentAuthRevision,protectedResponse} from "./desktopAuth";
import {assertLibrarySession} from "./librarySession";
import {verifyDownloadAttempt} from "./offlineCache";
import {pendingLibraryRestore} from "./restoreIdentity";
import {useSettingsStore} from "../../stores/useSettingsStore";

interface Source {
  backend:ProgressBackend;
  controller:AbortController;
  native:boolean;
  storageKey:string;
  token:string;
}
interface Tail { offset:number; total:number; tag:string }
type NativePage={bytes:number[];contentType:string;partial?:Tail;appended?:boolean};
const limit=32*1024*1024;
const incomplete=()=>new Error("Incomplete image. Retry this chapter.");
const strong=(tag:string)=>/^"[\x21\x23-\x7e]+"$/.test(tag) && tag.length<=256;

function full(response:Response){
  if(response.status===401 || response.status===403)throw Error("Access denied. Reconnect or check your account permissions before retrying.");
  if(response.status!==200)throw Error(`Chapter page could not be downloaded (HTTP ${response.status}).`);
  if(response.headers.has("content-range"))throw incomplete();
  return response;
}

// Retain only the prefix of this active GET. Never persist partial images or
// splice decoded bytes from a compressed/opaque representation.
export async function recoverImage(url:string, first:Response, signal:AbortSignal, recheck:()=>Promise<void>):Promise<Response>{
  full(first);
  const tag=first.headers.get("etag")??"";
  const total=Number(first.headers.get("content-length"));
  const type=first.headers.get("content-type")??"";
  if(!first.body || first.type==="cors" || first.redirected || first.url!==url ||
    !strong(tag) || first.headers.has("content-encoding") ||
    first.headers.get("accept-ranges")?.toLowerCase()!=="bytes" ||
    !Number.isSafeInteger(total) || total<=0 || total>limit || !type.startsWith("image/"))return first;
  const reader=first.body.getReader();
  // Bound memory even when the server delivers many tiny chunks.
  const bytes=new Uint8Array(total);
  let offset=0,ended=false;
  try{
    for(;;){
      const {value,done}=await reader.read();
      if(done){ended=true;break}
      offset+=value.byteLength;
      if(offset>total){await reader.cancel();throw incomplete()}
      bytes.set(value,offset-value.byteLength);
    }
  }catch(error){
    if(!offset || offset>=total || signal.aborted)throw error;
  }finally{reader.releaseLock()}
  signal.throwIfAborted();
  if(offset===total && ended)return new Response(bytes,{headers:first.headers});
  if(!offset)throw incomplete();
  await recheck();
  signal.throwIfAborted();
  const tail=await fetch(url,{signal,mode:"same-origin",cache:"no-store",redirect:"error",
    headers:{Range:"bytes="+offset+"-","If-Range":tag}});
  if(tail.status!==206){
    full(tail);
    const size=Number(tail.headers.get("content-length"));
    const encoded=tail.headers.has("content-encoding");
    if(tail.url!==url || tail.redirected || size>limit)throw incomplete();
    let received=0;
    const bounded=tail.body?.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
      transform(chunk,out){
        received+=chunk.byteLength;
        if(received>limit)throw incomplete();
        out.enqueue(chunk);
      },
    }));
    const replacement=await new Response(bounded,{headers:tail.headers}).blob();
    signal.throwIfAborted();
    if(!replacement.size || (!encoded && tail.headers.has("content-length") && size!==replacement.size) ||
      (tail.headers.get("etag")===tag && replacement.size!==total))throw incomplete();
    await recheck();
    return new Response(replacement,{headers:tail.headers});
  }
  const h=tail.headers;
  if(tail.url!==url || tail.redirected || h.get("etag")!==tag ||
    h.get("content-type")!==type || h.has("content-encoding") ||
    h.get("content-range")!==`bytes ${offset}-${total-1}/${total}` ||
    Number(h.get("content-length"))!==total-offset){
    await tail.body?.cancel();
    throw incomplete();
  }
  const suffix=await tail.arrayBuffer();
  signal.throwIfAborted();
  if(suffix.byteLength!==total-offset)throw incomplete();
  await recheck();
  bytes.set(new Uint8Array(suffix),offset);
  return new Response(bytes,{headers:first.headers});
}

export async function fetchDownloadPage(url:string,entry:Source,check:()=>void,network:()=>Promise<void>){
  const {backend,controller:{signal},storageKey,token}=entry;
  const {serverBaseUrl,libraryId}=backend;
  const profile=useSettingsStore.getState().activeProfileId;
  const auth=currentAuthRevision();
  const current=()=>{
    check();
    const settings=useSettingsStore.getState();
    if(!libraryId || settings.activeProfileId!==profile || currentAuthRevision()!==auth ||
      settings.serverBaseUrl.replace(/\/+$/,"")!==serverBaseUrl || settings.mockMode ||
      settings.experience?.incognito || settings.experience?.privacyCurtain ||
      pendingLibraryRestore(serverBaseUrl))throw incomplete();
  };
  const recheck=async()=>{
    current();await network();current();
    await assertLibrarySession(serverBaseUrl,libraryId);
    await verifyDownloadAttempt(storageKey,token);
    current();
  };
  check();
  const prefs=useSettingsStore.getState().experience;
  const eligible=!!libraryId && !backend.isDemo && !prefs?.incognito && !prefs?.privacyCurtain;
  if(!entry.native || backend.isDemo){
    const result=await fetch(url,{mode:"cors",signal});
    if(!eligible || new URL(url).origin!==location.origin)return full(result);
    return recoverImage(url,result,signal,recheck);
  }
  const protectedPage=await protectedResponse(url,serverBaseUrl,signal);
  if(protectedPage)return full(protectedPage);
  check();
  const initial=await invoke<NativePage>("fetch_local_page",{url,serverBaseUrl,allowPartial:eligible});
  check();
  const response=(page:NativePage)=>new Response(new Uint8Array(page.bytes),{headers:{"content-type":page.contentType}});
  const resume=initial.partial;
  if(!resume)return response(initial);
  if(!eligible || resume.offset!==initial.bytes.length || !strong(resume.tag) ||
    resume.offset<=0 || resume.offset>=resume.total || resume.total>limit)throw incomplete();
  await recheck();
  const tail=await invoke<NativePage>("fetch_local_page",{url,serverBaseUrl,resume});
  await recheck();
  if(tail.partial)throw incomplete();
  if(!tail.appended)return response(tail);
  if(tail.contentType!==initial.contentType || tail.bytes.length!==resume.total-resume.offset)throw incomplete();
  return new Response(new Blob([new Uint8Array(initial.bytes),new Uint8Array(tail.bytes)],{type:initial.contentType}));
}

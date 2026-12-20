import {useLayoutEffect,useRef,useState} from "react";
import {quickOwner} from "../../app/quickDraft";
import {currentAuthRevision,useDesktopAuthRevision} from "../../api/suwayomi/desktopAuth";
import {useSettingsStore} from "../../stores/useSettingsStore";
import {bookKey,labelChannel,readLabels,type Label,type LabelBook} from "./labelStorage";

export function permitted(owner:string,auth:number){
  const {experience}=useSettingsStore.getState();
  return !!owner && !experience.incognito && !experience.privacyCurtain &&
    auth===currentAuthRevision() && owner===quickOwner();
}

export function useLabels(owner:string,book?:LabelBook){
  const hidden=useSettingsStore(s=>s.experience.incognito || s.experience.privacyCurtain);
  const auth=useDesktopAuthRevision();
  const scope=!hidden && permitted(owner,auth)?JSON.stringify([owner,auth,book && bookKey(book)]):"";
  const [data,set]=useState<{scope:string;labels?:Label[]}>();
  const count=useRef(0);
  async function reload(){
    const version=++count.current;
    if(!scope)return;
    let labels:Label[]|undefined;
    try{labels=await readLabels(owner,book)}catch{ /* explicit retry */ }
    if(count.current===version && permitted(owner,auth))set({scope,labels});
  }
  useLayoutEffect(()=>{
    if(!scope){set(undefined);return}
    void reload();
    const refresh=()=>void reload();
    let changes:BroadcastChannel|undefined;
    try{changes=new BroadcastChannel(labelChannel);changes.onmessage=refresh}catch{ /* refresh on focus */ }
    window.addEventListener("focus",refresh);
    return ()=>{count.current++;changes?.close();window.removeEventListener("focus",refresh)};
  },[scope]);
  return {scope,auth,reload,labels:scope && data?.scope===scope?data.labels:undefined,
    failed:!!scope && data?.scope===scope && !data.labels};
}

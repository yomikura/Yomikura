import {useEffect,useRef,useState,type RefObject} from "react";
import {ThemedSelect} from "../components/ui/ThemedSelect";

const shortNames:Record<string,string>={
  "reading-display-title":"Display",
  "chapter-continuation-title":"Continuation",
  "reader-wide-title":"Wide pages",
  "reader-presets-title":"Presets",
  "reader-shortcuts-title":"Shortcuts",
};

// Use the headings that actually mounted for this platform, profile and route.
// Rebuild only when sections appear or disappear, never on scroll.
export function SettingsIndex({content,section}:{content:RefObject<HTMLDivElement>;section:string}){
  const [items,setItems]=useState<{node:HTMLElement;label:string}[]>([]);
  const selected=useRef<HTMLElement>();
  useEffect(()=>{
    const root=content.current;
    if(!root)return;
    const collect=()=>{
      const next=Array.from(root.querySelectorAll<HTMLElement>("h2,h3[id]"))
        .filter(h=>!h.closest("[hidden],details:not([open]),dialog"))
        .map(node=>({node,label:shortNames[node.id] || node.textContent?.trim() || ""}))
        .filter(item=>item.label);
      setItems(previous=>previous.length===next.length && next.every((x,i)=>x.node===previous[i].node && x.label===previous[i].label)?previous:next);
    };
    collect();
    const observer=new MutationObserver(records=>{
      if(records.some(r=>r.type==="attributes" || [...r.addedNodes,...r.removedNodes].some(n=>n instanceof Element &&
         (n.matches("h2,h3[id]") || n.querySelector("h2,h3[id]")))))collect();
    });
    observer.observe(root,{childList:true,subtree:true,attributeFilter:["hidden","open"]});
    return ()=>observer.disconnect();
  },[content]);
  if(items.length<2)return null;
  return <div className="room-index">
    <ThemedSelect aria-label={section==="reader"?"Jump to reader preferences":"Jump to section"} value="" placeholder="Jump to section"
      onValueChange={value=>{selected.current=items[Number(value)]?.node}}
      onCloseAutoFocus={event=>{
        const target=selected.current;
        selected.current=undefined;
        if(!target || !target.isConnected || !content.current?.contains(target))return;
        event.preventDefault();
        target.tabIndex=-1;
        target.focus({preventScroll:true});
        target.scrollIntoView({block:"start",behavior:"instant"});
      }}>
      {items.map(({label},i)=><option key={i} value={String(i)}>{label}</option>)}
    </ThemedSelect>
  </div>
}

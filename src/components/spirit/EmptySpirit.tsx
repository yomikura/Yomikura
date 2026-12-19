import {createContext,lazy,Suspense,useContext,useMemo,type ReactNode} from "react";
import {useLocation} from "react-router-dom";
import {useSettingsStore} from "../../stores/useSettingsStore";

const Illustration=lazy(()=>import("./SpiritIllustration"));
export type Scene="shelf"|"search"|"journal"|"offline"|"quiet"|"lost";
export type Visit={pose?:string; scene?:Scene};
const VisitContext=createContext<Visit|undefined>(undefined);

// Search strings, result counts and query refreshes are not visits.
export function SpiritVisit({entry,children,shelf}:{entry?:string|number|null;children:ReactNode;shelf?:boolean}){
  const {pathname}=useLocation();
  const visit=useMemo<Visit>(()=>({scene:shelf?"shelf":undefined}),[entry,pathname]);
  return <VisitContext.Provider value={visit}>{children}</VisitContext.Provider>;
}

export function EmptySpirit({scene}:{scene:Scene}){
  const enabled=useSettingsStore(s=>s.showReadingSpirit && !s.experience.incognito);
  const visit=useContext(VisitContext);
  if(!enabled)return null;
  return <span aria-hidden="true" className="empty-spirit-frame" style={{display:"block",width:"min(198px,100%)",aspectRatio:"200/154",margin:"0 auto 14px"}}>
    <Suspense fallback={null}><Illustration scene={visit?.scene??scene} visit={visit}/></Suspense>
  </span>;
}

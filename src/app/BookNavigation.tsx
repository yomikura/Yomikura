import { useTranslation } from "../hooks/useTranslation";
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Link, Navigate, Outlet, useLocation, useNavigate, useNavigationType, type LinkProps, type Location } from "react-router-dom";
import { useSettingsStore } from "../stores/useSettingsStore";
import { quickOwner } from "./quickDraft";
import { LIBRARY_SESSION_EVENT } from "../api/suwayomi/librarySession";
import { currentAuthRevision, useDesktopAuthRevision } from "../api/suwayomi/desktopAuth";

type Place = { to: string; state: { resumeEntry: string } };
type Trail = { list?: Place; book?: string; reader?: boolean };
const discovery = ["/browse","/browse/sources","/browse/search","/browse/extensions","/extensions","/browse/extension-repos","/extensions/repos"];
const destination = (path:string) => discovery.includes(path) ? "/browse/sources" : path;

export function bounded<K,V>(map:Map<K,V>, key:K, value:V) {
  map.delete(key);
  map.set(key,value);
  if(map.size>100) map.delete(map.keys().next().value!);
}

function workspace(privateMode:boolean, entries=new Map<string,string>(), stamp="", localId="") {
  return {
    privateMode, entries, stamp, localId, token:Symbol(), views:new Map<string,object>(), routes:new Map<string,Place>(),
    shelves:new Map<string,number>(), trails:new Map<string,Trail>(), previous: {} as Trail,
    positions:new Map<string,{x:number;y:number;book?:string}>(),
  };
}
const Views = createContext<ReturnType<typeof workspace> | null>(null);
export function useWorkspace(){
  const memory=useContext(Views);
  const [fallback]=useState(()=>memory?undefined:workspace(true));
  return memory??fallback!;
}

function listen(listener:()=>void){
  window.addEventListener(LIBRARY_SESSION_EVENT,listener);
  window.addEventListener("storage",listener);
  const unsubscribe=useSettingsStore.subscribe(listener);
  return ()=>{unsubscribe();window.removeEventListener("storage",listener);window.removeEventListener(LIBRARY_SESSION_EVENT,listener)};
}

export function BookNavigation({ children }: { children: ReactNode }) {
  const owner=useSyncExternalStore(listen,quickOwner);
  const privacy=useSettingsStore(s=>s.experience.incognito || s.experience.privacyCurtain);
  const auth=useDesktopAuthRevision();
  // A change of authority retires the entire volatile stack, including POP entries.
  // Retain only entry keys and opaque generation IDs across a scope change.
  // Never let an old URL become the next library's search defaults.
  const entries=useRef(new Map<string,string>());
  const previous=useRef<{base:string;marked:boolean;stamp:string}>();
  const identity=useMemo(()=>{
    const [profile,backend,marker]=owner ? JSON.parse(owner) : [];
    const base=JSON.stringify([profile,backend,privacy,auth]);
    // A fresh connection acquires its first marker after mounting. A
    // replacement, sign-out or privacy change must invalidate the old URLs.
    const old=previous.current;
    const stamp=marker && old?.base===base && !old.marked ? old.stamp :
      (globalThis.crypto?.randomUUID?.() ?? Date.now()+"-"+Math.random());
    // Local metadata filters may be used on an offline reload of the same
    // marked library. No endpoint, query text or title enters this stamp.
    const localId=!privacy && profile && marker ? JSON.stringify([profile,marker]) : stamp;
    return {base,marked:!!marker,stamp,localId};
  },[owner,privacy,auth]);
  useLayoutEffect(()=>{
    if(privacy || auth || previous.current && previous.current.stamp!==identity.stamp){
      try{sessionStorage.removeItem(querySession)}catch{ /* unavailable */ }
    }
    previous.current=identity;
  },[identity,privacy,auth]);
  const memory=useMemo(()=>workspace(privacy,entries.current,identity.stamp,identity.localId),[identity,privacy]);
  return <Views.Provider value={memory}>{children}</Views.Provider>;
}

// Match the router's case-insensitive, decoded segments for classification
// only. Keep the original spelling and parameters in the actual destination.
function routePath({pathname}:Location){
  let path=pathname;
  try{path=pathname.split("/").map(s=>decodeURIComponent(s).split("/").join("%2F")).join("/")}catch{ /* malformed URL stays literal */ }
  return path.toLowerCase().replace(/\/+$/,"");
}

// Allow a deliberate reload of a submitted public search in this tab
// only. The marker is never reused on Back, login, lock, or private entry.
const querySession="yomikura-browse-reload";
const initialEntry=typeof window==="undefined"?undefined:window.history?.state?.key??"default";
const initialVisit=typeof window==="undefined"?undefined:window.history?.state?.browseVisit;
function canReload(stamp:string){
  try{
    return stamp===initialVisit && (history.state?.key??"default")===initialEntry && !useSettingsStore.getState().experience.incognito &&
      !useSettingsStore.getState().experience.privacyCurtain &&
      !currentAuthRevision() && !!quickOwner() &&
      performance.getEntriesByType("navigation")[0] &&
      (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).type==="reload" &&
      sessionStorage.getItem(querySession)===JSON.stringify([stamp,quickOwner()]);
  }catch{return false}
}

function stale(memory:ReturnType<typeof workspace>,location:Location){
  const path=routePath(location);
  const stored=window.history.state;
  const original=memory.entries.get(location.key);
  if(original!==undefined)return original!==memory.stamp;
  if((stored?.key??"default")!==location.key)return false;
  if(path==="/library" && stored?.shelfVisit)return stored.shelfVisit!==memory.localId;
  return !!stored?.browseVisit && stored.browseVisit!==memory.stamp && !canReload(stored.browseVisit);
}

export function BrowseOutlet(){
  const memory=useWorkspace();
  const location=useLocation();
  const path=routePath(location);
  const backdrop=window.history.state?.usr?.settingsBackdrop;
  if(backdrop?.key===location.key && (location.search || path.startsWith("/browse/") ||
    path.startsWith("/manga/")) && memory.entries.get(location.key)!==memory.stamp)return null;
  if(stale(memory,location)){
    // An outgoing suspended route must not redirect over a newer navigation.
    if ((window.history.state?.key??"default")!==location.key)return null;
    if(path.startsWith("/browse/"))return <Navigate key={location.key} replace to="/browse/sources"/>;
    if(path.startsWith("/manga/") || path==="/library" && location.search)return <Navigate key={location.key} replace to="/library"/>;
  }
  return <Outlet/>;
}

export function useDestination(){
  const memory=useWorkspace();
  return (path:string)=>memory.routes.get(path) ?? {to:path,state:undefined};
}

// Only primary navigation resumes a section. Explicit routes (e.g. queue
// notifications) and ordinary history entries keep their own targets.
export function rememberPlace(memory:ReturnType<typeof workspace>, location:Location, pop:boolean){
  const path=routePath(location);
  if(stale(memory,location) && (location.search || path.startsWith("/manga/") || path.startsWith("/browse/")))return;
  if(location.search || path.startsWith("/manga/") || path.startsWith("/browse/"))
    memory.entries.set(location.key,memory.stamp);
  // After a reload the in-memory owner map is gone. An opaque stamp keeps
  // Back from submitting an old source query to a newly connected server.
  if(path==="/library" && location.search && (history.state?.key??"default")===location.key &&
      history.state?.shelfVisit!==memory.localId)history.replaceState({...history.state,shelfVisit:memory.localId},"");
  if(path.startsWith("/browse/") && location.search && (history.state?.key??"default")===location.key){
    if(history.state?.browseVisit!==memory.stamp)history.replaceState({...history.state,browseVisit:memory.stamp},"");
    if(!memory.privateMode && !currentAuthRevision() && quickOwner()){
      try{sessionStorage.setItem(querySession,JSON.stringify([memory.stamp,quickOwner()]))}catch{ /* deny automatic reload */ }
    }
  }
  if(memory.privateMode)return;
  const {pathname,key,search,hash}=location;
  const root=destination(path);
  const section=["/library","/history","/downloads","/updates","/browse/sources","/upcoming"].includes(root);
  const place={to:pathname+search+hash,state:{resumeEntry:key}};
  if(section){
    // Discover restores the tab and draft without sending a fresh source search.
    const to=path==="/browse/search" || path==="/downloads" ? pathname : pathname+search;
    memory.routes.set(root,{to,state:{resumeEntry:key}});
  }
  const prior=memory.previous;
  const trail:Trail=memory.trails.get(key) ?? (section || listName(path) ? {list:place} : pop?{}:
    path.startsWith("/reader/") ? {...prior,reader:true} :
    path.startsWith("/manga/") ? {book:path,list:location.state?.bookList || prior.reader && (!prior.book || prior.book===path) ? prior.list : undefined} :
    {});
  memory.previous=trail;
  bounded(memory.trails,key,trail);
}

/** Immutable snapshots for Back/Forward, copied when a primary destination is revisited. */
export function useBookListView<T extends object>(defaults: T, scope?: string) {
  const memory=useWorkspace();
  const { key,pathname,state,search }=useLocation();
  const navigation=useNavigationType();
  const id=(entry:string)=>JSON.stringify([entry,pathname,scope]);
  const saved=()=>!memory.privateMode && (memory.views.get(id(key)) ??
    (state?.resumeEntry && memory.views.get(id(state.resumeEntry)))) as T|undefined;
  const [entry,setEntry]=useState(()=>({memory,key,pathname,scope,search,view:saved()||defaults}));
  const changed=entry.memory!==memory || entry.scope!==scope || entry.pathname!==pathname;
  // A rapid departure and return can reuse the mounted route while the
  // intermediate screen suspends. The router can replace that entry. Only
  // an in-place edit of the query may carry an active private view.
  const carry = !changed && navigation!=="POP" && (!memory.privateMode || navigation==="REPLACE" && state?.editView===entry.key && entry.search!==search);
  const view=changed || entry.key!==key ? saved() || (carry ? entry.view : defaults) : entry.view;
  if(changed || entry.key!==key)setEntry({memory,key,pathname,scope,search,view});
  useLayoutEffect(()=>{
    if(!memory.privateMode)bounded(memory.views,id(key),view);
  },[memory,pathname,key,scope,view]);
  const update=(patch:Partial<T>)=>setEntry(previous=>previous.memory===memory && previous.key===key && previous.scope===scope
    ? {...previous,view:{...previous.view,...patch}}:previous);
  return [view,update] as const;
}

type Click = Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;
export const isPrimaryClick = (event: Click) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;

const listLabels: Record<string, "downloads"|"upcoming"|"library"|"updates"|"history"|"search"|undefined> = {
  "/downloads": "downloads", "/upcoming": "upcoming", "/library": "library", "/updates": "updates", "/history": "history", "/browse/search": "search",
};

function listName(pathname: string) {
  const path = pathname.replace(/\/$/, "");
  return listLabels[path] ?? (/^\/browse\/[^/]+$/.test(path) ? "source" : undefined);
}

export function BookLink({ bookId, ...props }: Omit<LinkProps, "to" | "replace" | "state"> & { bookId: string | number }) {
  const { pathname } = useLocation();
  return <Link {...props} to={`/manga/${bookId}`} state={{ bookList: pathname }} data-book-link={bookId} />;
}

export function BookBackLink({ children, className }: { children: ReactNode | ((destination: string) => ReactNode); className: string }) {
  const location=useLocation();
  const memory=useWorkspace();
  const prior=memory.previous;
  const returnTo=memory.trails.get(location.key)?.list ??
    (prior.reader && (!prior.book || prior.book===location.pathname) ? prior.list : undefined);
  const from: unknown = returnTo?.to ?? (typeof location.state?.bookList==="string" ? location.state.bookList.split(/[?#]/,1)[0] : undefined);
  const name = typeof from === "string" && listName(from.split(/[?#]/, 1)[0]);
  const navigate = useNavigate();
  const destination = name || "library";
  const {t,language}=useTranslation();
  const place=t(destination==="upcoming"?"nav_upcoming":destination==="source"?"lib_source":destination);
  const label=t("detail_back",{place:language==="en"?destination:place});
  return <Link className={className} to={name && typeof from === "string" ? from : "/library"} state={returnTo?.state} aria-label={label} data-tooltip="" onClick={(event) => {
    if (location.state?.bookList && name && window.history.state?.idx > 0 && isPrimaryClick(event)) {
      event.preventDefault();
      navigate(-1);
    }
  }}>
    {typeof children === "function" ? children(place) : children}
  </Link>;
}

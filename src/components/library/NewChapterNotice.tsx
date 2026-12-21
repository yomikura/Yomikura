import {useTranslation} from "../../hooks/useTranslation";
import {readLocal,seenReleases,storeLocal} from "../../features/updates/updateScope";
import {assertLibrarySession} from "../../api/suwayomi/librarySession";
import {signal as alertSignal} from "../../notifications/signal";
import {useUpdateScope} from "../../features/updates/updateScope";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bell, X } from "lucide-react";
import { Link } from "react-router-dom";
import { CHAPTER_NOTICE_CHANGED, changeChapterNotice, chapterNotice, chapterNoticeKey, checkChapterNotice } from "../../api/suwayomi/chapterNotices";
import type { ProgressBackend } from "../../api/suwayomi/backendIdentity";
import { quietForChapterNotices } from "../../stores/chapterNoticePreferences";
import { useSettingsStore } from "../../stores/useSettingsStore";

const dataConnection = () => (navigator as Navigator & { connection?: EventTarget & { saveData?: boolean } }).connection;
const dataSaver = () => dataConnection()?.saveData === true;
function subscribeToDataSaver(listener: () => void) {
  const connection = dataConnection();
  connection?.addEventListener?.("change", listener);
  return () => connection?.removeEventListener?.("change", listener);
}
function subscribeToNotices(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(CHAPTER_NOTICE_CHANGED, listener);
  return () => { window.removeEventListener("storage", listener); window.removeEventListener(CHAPTER_NOTICE_CHANGED, listener); };
}

export default function NewChapterNotice({ backend, completed, silent }: { silent?:boolean; backend: ProgressBackend; completed?: number }) {
  const {t} = useTranslation();
  const preferences = useSettingsStore((state) => state.experience.chapterNotices);
  const scope=useUpdateScope(backend);
  const ready=useSettingsStore(state=>state.connectionStatus==="connected" && !state.experience.incognito && !state.experience.privacyCurtain);
  const key = chapterNoticeKey(backend,scope.profile);
  const snapshot = useSyncExternalStore(subscribeToNotices, () => {
    try { return localStorage.getItem(key); } catch { return null; }
  });
  const { checked, pending,candidates } = chapterNotice(snapshot);
  const savingData = useSyncExternalStore(subscribeToDataSaver, dataSaver);
  const [, setClock] = useState(0);
  const [dismissed, setDismissed] = useState<number>();
  useEffect(()=>setDismissed(undefined),[key]);

  useEffect(() => {
    if (!pending) return;
    const refresh = () => setClock(Date.now());
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [pending]);

  const quiet=quietForChapterNotices(preferences,new Date());
  const shared=useSyncExternalStore(subscribeToNotices,()=>scope.sharedAllowed(false));
  const allowed=shared && ready && scope.valid && preferences.enabled && !(preferences.respectDataSaver && savingData);
  const result=useQuery({
    queryKey: ["updates", backend.key, backend.libraryId, "chapter-notice",completed,scope.profile,scope.auth,scope.raw,
      scope.scope.respectGroups ? scope.policies : null, quiet, allowed],
    queryFn: ({ signal }) => checkChapterNotice(backend, completed!, signal,scope),
    enabled: allowed && !!completed && (completed > checked || !!pending && completed===checked),
    refetchInterval: (query) => query.state.status === "error" ? 30_000 : false,
    staleTime:0,gcTime:0,
    retry: false,
  });

  const eligible = allowed && !quiet && !!pending && completed===checked && pending!==dismissed &&
    result.isFetchedAfterMount && !result.isFetching && !result.isError && !!result.data?.found;
  useEffect(()=>{
    if(!eligible || !scope.current() || !scope.owner || !candidates?.length)return;
    const books=new Set(candidates.map(c=>c.mangaId));
    alertSignal("chapters",backend,pending,false,{
      count:candidates.length,books:books.size,book:books.size===1?{id:candidates[0].mangaId,backend}:undefined,
      task:{name:"seen",run:async valid=>{
        const current=()=>valid() && scope.current() && scope.sharedAllowed(false) &&
          useSettingsStore.getState().experience.chapterNotices.enabled && localStorage.getItem(key)===snapshot;
        if(!current())return;
        await assertLibrarySession(backend.serverBaseUrl,backend.libraryId);
        const seenKey="yomi-updates-seen:"+scope.owner;
        const save=()=>{
          if(!current())return false;
          const raw=readLocal(seenKey);
          if(raw==="unavailable")throw Error();
          const merged=seenReleases(raw);
          for(const c of candidates)merged.add(JSON.stringify([c.mangaId,c.id,c.time]));
          storeLocal(seenKey,[...merged].slice(-5000));
          return true;
        };
        if(!await (navigator.locks?navigator.locks.request(seenKey,save):save()))return;
        await changeChapterNotice(key,prior=>current()?{checked:prior.checked}:prior);
        return t("feed_marked");
      }},
    });
  },[eligible,pending,backend]);
  if (silent || !eligible) return null;
  const dismiss = () => {
    if (!scope.current()) return;
    setDismissed(pending);
    void changeChapterNotice(key, (previous) => previous.pending === pending ? { checked: previous.checked } : previous).catch(() => undefined);
  };
  return <aside aria-label={t("feed_news")} className="yomi-surface mx-5 mt-4 flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
    <Bell aria-hidden="true" className="h-4 w-4" /><p role="status" className="min-w-32 flex-1">{t("alert_chapters")}</p>
    <Link to="/updates" className="yomi-text-link" onClick={dismiss}>{t("alert_viewUpdates")}</Link>
    <button type="button" aria-label={t("feed_dismiss")} className="yomi-icon-button" onClick={dismiss}><X aria-hidden="true" /></button>
  </aside>;
}

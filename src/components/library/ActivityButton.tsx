import { Opening } from "../../components/ui/Waiting";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Activity } from "lucide-react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "../../hooks/useTranslation";
import { useDownloadStore } from "../../stores/useDownloadStore";

const Panel = lazy(()=>import("./ActivityPanel"));

export function ActivityButton({labelled = false}: {labelled?:boolean}) {
  const {t} = useTranslation();
  const {pathname} = useLocation();
  const [entry,setEntry] = useState<string>();
  useEffect(()=>setEntry(undefined),[pathname]);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => {
    setEntry(undefined);
    requestAnimationFrame(() => trigger.current?.focus({preventScroll:true}));
  };
  const active = useDownloadStore(s=>Object.keys(s.activeDownloads).length);
  return <>
    <button ref={trigger} type="button" aria-haspopup="dialog" className={labelled ? "yomi-nav-link activity-trigger" : "yomi-icon-button activity-trigger"}
      data-active={active || undefined} data-tooltip="" aria-label={t("activity_hub")} onClick={()=>setEntry(pathname)}>
      <Activity aria-hidden="true"/>{labelled && <span>{t("activity_hub")}</span>}
    </button>
    {entry===pathname && createPortal(<Suspense fallback={<Opening message="wait_activity" close={close}/>}><Panel close={close}/></Suspense>,document.querySelector(".yomi-privacy-content") ?? document.body)}
  </>;
}

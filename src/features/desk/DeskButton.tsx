import {lazy,Suspense,useState} from "react";
import {createPortal} from "react-dom";
import {PanelsTopLeft} from "lucide-react";
import {useTranslation} from "../../hooks/useTranslation";
import {useSettingsStore} from "../../stores/useSettingsStore";
import {useProgressBackend} from "../../hooks/useProgressSynchronization";
import {useDesktopAuthRevision} from "../../api/suwayomi/desktopAuth";
import {Opening} from "../../components/ui/Waiting";

const ReadingDesk=lazy(()=>import("./ReadingDesk"));

export function DeskButton({currentBook}:{currentBook?:number}){
  const {t}=useTranslation();
  const backend=useProgressBackend();
  const profile=useSettingsStore(s=>s.activeProfileId);
  const auth=useDesktopAuthRevision();
  const hidden=useSettingsStore(s=>s.experience.incognito || s.experience.privacyCurtain);
  const [entry,open]=useState<string>();
  const owner=backend && profile && !hidden && (backend.isDemo || backend.libraryId)
    ? JSON.stringify([profile,backend.key,backend.libraryId]):"";
  const key=JSON.stringify([owner,auth]);
  if(entry && entry!==key)open(undefined);
  if(!backend || !owner)return null;
  const close=()=>open(undefined);
  return <>
    <button type="button" className="yomi-icon-button" aria-haspopup="dialog" aria-label={t("desk_title")}
      data-tooltip="" onClick={()=>open(key)}><PanelsTopLeft aria-hidden="true"/></button>
    {entry===key && createPortal(<Suspense fallback={<Opening close={close}/>}>
      <ReadingDesk owner={owner} auth={auth} backend={backend} currentBook={currentBook} close={close}/>
    </Suspense>,document.querySelector(".yomi-privacy-content")??document.body)}
  </>;
}

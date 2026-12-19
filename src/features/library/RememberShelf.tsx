import {useTranslation} from "../../hooks/useTranslation";
import {useProgressBackend} from "../../hooks/useProgressSynchronization";
import {useSettingsStore} from "../../stores/useSettingsStore";
import {quickOwner} from "../../app/quickDraft";

export function RememberShelf({selected}:{selected?:string|number|null}){
  const {t}=useTranslation();
  const backend=useProgressBackend();
  const {activeProfileId,experience,updateExperience}=useSettingsStore();
  const owner=JSON.stringify([activeProfileId,backend?.key,backend?.libraryId]);
  if(!activeProfileId || (!backend?.libraryId && !backend?.isDemo) || experience.incognito || experience.privacyCurtain)return null;
  const saved=experience.libraryViews[owner];
  const compact=selected!==undefined;
  return <label className={compact?"yomi-filter-sort-setting":"yomi-preference-toggle room-toggle"}>
    {!compact && <span><strong>{t("remember_shelf")}</strong><small>{t("remember_shelf_hint")}</small></span>}
    <input type="checkbox" aria-label={t("remember_shelf")} checked={saved?.home!==undefined}
      onChange={event=>{
        if(owner!==quickOwner())return;
        const home=event.target.checked ? String(selected??"") : undefined;
        updateExperience(current=>({libraryViews:{...current.libraryViews,[owner]:{...current.libraryViews[owner],home}}}));
      }}/>{compact && t("remember_shelf")}
  </label>;
}

import {it,expect} from "vitest";
import english from "./preferences/preferences-en";
import {preferencePacks,interpolate} from "./preferences/usePreferenceCopy";
import {translations} from "./translations";
import {findSettings,readerKeys} from "../components/settings/settingsSearchIndex";

it("keeps localized preference search, labels and substitutions aligned",async()=>{
  const variables=(s:string)=>s.match(/\{\w+\}/g)?.sort()??[];
  for(const language of Object.keys(translations)){
    const copy=language==="en"?english:await preferencePacks["./preferences-"+language+".ts"]();
    expect(Object.keys(copy).sort()).toEqual(Object.keys(english).sort());
    for(const key of Object.keys(english) as (keyof typeof english)[]){
      expect(copy[key].trim()).not.toBe("");
      expect(variables(copy[key]),language+" "+key).toEqual(variables(english[key]));
    }
    for(const key of readerKeys){
      expect(copy[key]).toBeTruthy();
    }
    for(const [id,label] of [["appearance-cover-atmosphere",copy.atmosphere],["appearance-chapter-dates",copy.dateFormat],["reader-page-scaling",copy.scaling],["storage-preload-pages",copy.preload],["read-background",copy.background],["setup-again",copy.setupAgain],["reset-settings",copy.resetAll]]){
      const results=findSettings(label,k=>translations[language][k],true,undefined,copy);
      expect(results).toContainEqual(expect.objectContaining({id,label}));
    }
  }
  expect(interpolate(english.deletePreset,{name:"$& {n}"})).toBe("Delete preset $& {n}");
});

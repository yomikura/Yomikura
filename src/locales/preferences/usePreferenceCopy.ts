import {useQuery} from "@tanstack/react-query";
import {useTranslation} from "../../hooks/useTranslation";
import english from "./preferences-en";

export type PreferenceCopy = typeof english;
export const preferencePacks = import.meta.glob<PreferenceCopy>(
  ["./preferences-*.ts", "!./preferences-en.ts"], {import:"default"},
);

// Settings and Quick Open share a single load per language. Keep the
// English controls available even when an optional pack is offline.
export function usePreferenceCopy(){
  const {language}=useTranslation();
  const load=preferencePacks["./preferences-"+language+".ts"];
  const {data}=useQuery({
    queryKey:["preference-copy",language],queryFn:()=>load(),
    enabled:!!load, staleTime:Infinity, retry:false,
  });
  return data ?? english;
}

export function interpolate(text:string,values:Record<string,string|number>){
  return text.replace(/\{(\w+)\}/g,(token,key:string)=>String(values[key]??token));
}

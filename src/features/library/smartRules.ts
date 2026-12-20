import type {ChapterFacts} from "./chapterFacts";
import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { openDeviceDatabase } from "../../api/suwayomi/deviceDatabase";
import { parseHistoryTimestamp } from "../history/historyModel";

export type Rule = {
  id: string;
  name: string;
  min: number;
  max?: number;
  idle: number;
  completed: boolean;
  device: boolean;
  run?: true;
  gaps?: true;
};

export type SmartBook = {
  id: number | string;
  title: string;
  sourceId?: unknown;
  chapters?: {totalCount:number};
  status?: string | null;
  unreadCount: number;
  latestReadChapter?: {lastReadAt?: unknown} | null;
};

export const rulePrefix = "smart:custom:";
const keyFor = (owner: string) => "yomikura-smart-shelves-v1:" + owner;
const channel = "yomikura-smart-shelves";
const fields = new Set(["id", "name", "min", "max", "idle", "completed", "device", "run", "gaps"]);
export const nameKey = (name: string) => name.trim().normalize("NFKC").toLowerCase();

export function matchesRule(book: SmartBook, rule: Rule, copies: number, now: number, facts?: ChapterFacts) {
  if (rule.run && !facts?.runs.has(Number(book.id)) || rule.gaps && !facts?.gaps.has(Number(book.id))) return false;
  if (!Number.isSafeInteger(book.unreadCount) || book.unreadCount < rule.min ||
      rule.max !== undefined && book.unreadCount > rule.max) return false;
  if (rule.completed && book.status !== "COMPLETED" || rule.device && !(copies > 0)) return false;
  if (!rule.idle) return true;
  const last = parseHistoryTimestamp(book.latestReadChapter?.lastReadAt);
  return last > 0 && last <= now - rule.idle * 86400000;
}

const integer = (n:number) => Number.isSafeInteger(n) && n>=0 && n<=999999;
export function validRule(r: Rule) {
  return !!r && Object.keys(r).every(key => fields.has(key)) && typeof r.id==="string" && /^smart:custom:[a-z0-9-]{1,64}$/.test(r.id) &&
    typeof r.name==="string" && !!r.name.trim() && r.name.length<=60 &&
    integer(r.min) && (r.max===undefined || integer(r.max) && r.max>=r.min) &&
    integer(r.idle) && typeof r.completed==="boolean" && typeof r.device==="boolean" &&
    (r.gaps===undefined || r.gaps===true) && (r.run===undefined || r.run===true) &&
    !!(r.min || r.max!==undefined || r.idle || r.completed || r.device || r.run || r.gaps);
}

export function decodeRules(raw:string|null): Rule[] | undefined {
  if (typeof raw !== "string" || raw.length>32768) return;
  try {
    const rules = JSON.parse(raw);
    if (Array.isArray(rules) && rules.length<=50 && rules.every(validRule) &&
        new Set(rules.map(r=>r.id)).size===rules.length &&
        new Set(rules.map(r=>nameKey(r.name))).size===rules.length) return rules;
  } catch { /* Never overwrite unreadable preferences. */ }
}

// A single storage authority on both hosts, including plain HTTP LAN clients.
// The preview's earlier localStorage data is only a fallback for a missing row.
async function transact(owner:string, edit?:{base:string; value:string; current:()=>boolean}) {
  if (!owner) throw new Error("Missing library");
  const db=await openDeviceDatabase(channel,1,db=>db.createObjectStore("rules"));
  try {
    return await new Promise<string>((resolve,reject)=>{
      const tx=db.transaction("rules",edit?"readwrite":"readonly");
      const store=tx.objectStore("rules");
      const request=store.get(owner);
      let value:string;
      tx.onabort=()=>reject(tx.error ?? new Error("Collection changed"));
      tx.oncomplete=()=>resolve(value);
      request.onsuccess=()=>{
        try {
          value=request.result===undefined ? localStorage.getItem(keyFor(owner)) ?? "[]" : request.result;
          if (!decodeRules(value)) throw new Error("Unreadable collections");
          if (!edit) return;
          if (value!==edit.base || !edit.current()) throw new Error("Collection changed");
          value=edit.value;
          store.put(value,owner);
        } catch {
          tx.abort();
        }
      };
    });
  } finally { db.close(); }
}

export const readRules=(owner:string)=>transact(owner);

export function useSmartShelves(owner:string) {
  const client=useQueryClient();
  const key=useMemo(()=>[channel,owner],[owner]);
  const query=useQuery({queryKey:key,queryFn:()=>readRules(owner),enabled:!!owner,retry:false,gcTime:0});
  useEffect(()=>{
    if (!owner || typeof BroadcastChannel==="undefined") return;
    let updates: BroadcastChannel;
    try { updates=new BroadcastChannel(channel); }
    catch { return; }
    updates.onmessage=()=>void client.invalidateQueries({queryKey:key});
    return ()=>updates.close();
  },[client,key,owner]);
  const raw=query.isError?null:query.data;
  const rules=useMemo(()=>decodeRules(raw??null),[raw]);
  return {
    rules,raw,update:(value:string)=>client.setQueryData(key,value),
    refresh:()=>client.invalidateQueries({queryKey:key,exact:true}),
  };
}

export async function saveRules(owner:string,base:string,next:Rule[],current:()=>boolean) {
  const value=JSON.stringify(next);
  if (!decodeRules(base) || !decodeRules(value)) throw new Error("Invalid collection");
  await transact(owner,{base,value,current});
  // Notifications are an optimization. The transaction protects stale edits
  // even if another tab cannot receive a notification.
  try {
    const updates=new BroadcastChannel(channel);
    updates.postMessage(null);
    updates.close();
  } catch { /* Refetch on focus remains available. */ }
  return value;
}

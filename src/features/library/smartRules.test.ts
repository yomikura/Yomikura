// @vitest-environment happy-dom
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";
import { decodeRules,matchesRule,saveRules,readRules,validRule,type Rule } from "./smartRules";

const weekend:Rule={id:"smart:custom:test",name:"Weekend",min:10,idle:0,completed:false,device:false};
const now=Date.UTC(2026,8,1);
const book={id:1,title:"Anthology",unreadCount:10,status:"COMPLETED",latestReadChapter:{lastReadAt:now-60*86400000}};
beforeEach(()=>{localStorage.clear();vi.stubGlobal("indexedDB",new IDBFactory())});

it("combines boundaries inclusively and recalculates membership",()=>{
  const r={...weekend,max:10,idle:60,completed:true,device:true};
  expect(matchesRule(book,r,1,now)).toBe(true);
  for (const patch of [{unreadCount:9},{unreadCount:11},{status:"UNKNOWN"},{latestReadChapter:null}])
    expect(matchesRule({...book,...patch},r,1,now)).toBe(false);
  expect(matchesRule(book,r,0,now)).toBe(false);
  expect(matchesRule(book,r,1,now-1)).toBe(false);
});
it("rejects malformed, duplicate, or unrestricted rules",()=>{
  for(const patch of [{min:0},{min:-1},{idle:.5},{max:1},{name:" "},{id:"smart:reading"}])
    expect(validRule({...weekend,...patch})).toBe(false);
  expect(decodeRules(JSON.stringify([weekend,weekend]))).toBeUndefined();
  expect(decodeRules("broken")).toBeUndefined();
});
it("rejects stale edits and leaves unrelated library preferences intact",async()=>{
  await saveRules("a","[]",[weekend],()=>true);
  await saveRules("b","[]",[weekend],()=>true);
  await expect(saveRules("a","[]",[],()=>true)).rejects.toThrow();
  await expect(saveRules("a",JSON.stringify([weekend]),[],()=>false)).rejects.toThrow();
  expect(await readRules("a")).toBe(JSON.stringify([weekend]));
  await saveRules("a",JSON.stringify([weekend]),[],()=>true);
  expect(await readRules("b")).toBe(JSON.stringify([weekend]));
});

it("serializes simultaneous edits without Web Locks",async()=>{
  const saves=await Promise.allSettled(["One","Two"].map(name=>saveRules("a","[]",[{...weekend,name}],()=>true)));
  expect(saves.filter(result=>result.status==="fulfilled")).toHaveLength(1);
  expect(saves.filter(result=>result.status==="rejected")).toHaveLength(1);
  expect(decodeRules(await readRules("a"))?.[0].name).toMatch(/^(One|Two)$/);
});
it("does not erase unsupported fields or duplicate names",async()=>{
  for (const value of [[{...weekend,unexpected:1}],[weekend,{...weekend,id:"smart:custom:2",name:"  WEEKEND "}]]) {
    const raw=JSON.stringify(value);
    expect(decodeRules(raw)).toBeUndefined();
    localStorage.setItem("yomikura-smart-shelves-v1:a",raw);
    await expect(saveRules("a","[]",[weekend],()=>true)).rejects.toThrow();
    expect(localStorage.getItem("yomikura-smart-shelves-v1:a")).toBe(raw);
  }
});
it("removal never resurrects old preview data",async()=>{
  const old=JSON.stringify([weekend]);
  localStorage.setItem("yomikura-smart-shelves-v1:a",old);
  expect(await readRules("a")).toBe(old);
  await saveRules("a",old,[],()=>true);
  expect(await readRules("a")).toBe("[]");
});

// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { desk, channel } from "./deskStorage";

beforeEach(() => { vi.stubGlobal("indexedDB", new IDBFactory()); });
afterEach(() => { vi.unstubAllGlobals(); });

const current=()=>true;
const owner="profile-a/library-1";

test("concurrent desk actions preserve other windows' choices, scoped to the selected profile and library", async () => {
  const keep=(id:number)=>desk(owner,current,{kind:"keep",id});
  await Promise.all([keep(1),keep(2),keep(2)]);
  expect((await desk(owner,current)).open.sort()).toEqual([1,2]);
  await Promise.all([desk(owner,current,{kind:"close",id:1}),keep(3)]);
  expect(await desk(owner,current)).toEqual({open:[3,2],closed:[1]});
  for(const other of ["profile-b/library-1","profile-a/library-2"]) {
    expect(await desk(other,current)).toEqual({open:[],closed:[]});
  }
});

test("stale ownership and invalid IDs cannot alter another session", async () => {
  await desk(owner,current,{kind:"keep",id:1});
  let calls=0;
  await expect(desk(owner,()=>++calls===1,{kind:"close",id:1})).rejects.toThrow();
  for(const id of [NaN,1.2,-1,Number.MAX_SAFE_INTEGER+1]){
    await expect(desk(owner,current,{kind:"keep",id})).rejects.toThrow();
  }
  expect(await desk(owner,current)).toEqual({open:[1],closed:[]});
});

test("recently closed is bounded, reopens once and can be forgotten independently", async () => {
  for(let id=1;id<=10;id++){
    await desk(owner,current,{kind:"keep",id});
    await desk(owner,current,{kind:"close",id});
  }
  expect((await desk(owner,current)).closed).toEqual([10,9,8,7,6,5,4,3]);
  await desk(owner,current,{kind:"keep",id:9});
  expect((await desk(owner,current)).closed).not.toContain(9);
  expect(await desk(owner,current,{kind:"forget"})).toEqual({open:[9],closed:[]});
});

test("unrecognized records fail closed without overwriting a future format", async () => {
  await desk(owner,current);
  const future={open:[7],closed:[],extra:true};
  const db=await new Promise<IDBDatabase>(resolve=>{
    const open=indexedDB.open(channel);
    open.onsuccess=()=>resolve(open.result);
  });
  try {
    db.transaction("books","readwrite").objectStore("books").put(future,owner);
    await expect(desk(owner,current,{kind:"forget"})).rejects.toThrow();
    const record=db.transaction("books").objectStore("books").get(owner);
    expect(await new Promise(resolve=>{record.onsuccess=()=>resolve(record.result)})).toEqual(future);
  } finally { db.close(); }
});

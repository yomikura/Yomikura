// @vitest-environment happy-dom
import {beforeEach,afterEach,expect,it,vi} from "vitest";
import {IDBFactory} from "fake-indexeddb";
import {readLabels,reference,saveLabel,labelChannel} from "./labelStorage";

beforeEach(()=>{vi.stubGlobal("indexedDB",new IDBFactory())});
afterEach(()=>{vi.unstubAllGlobals()});

const book={owner:"first-library",id:20,title:"Shelf"};
const chapter={id:12,chapterNumber:1,name:"Meeting",scanlator:"Studio"};
const ref=reference(book,chapter);
const current=()=>true;
it("never replaces a concurrent edit or deletes from an older editor",async()=>{
  const edits=await Promise.allSettled(["One","Two"].map(text=>saveLabel(ref,undefined,text,current)));
  expect(edits.filter(r=>r.status==="fulfilled")).toHaveLength(1);
  const [label]=await readLabels(book.owner);
  await saveLabel(ref,label.revision,"Newer",current);
  await expect(saveLabel(ref,label.revision,"",current)).rejects.toThrow();
  await expect(saveLabel(ref,label.revision,"Older",current)).rejects.toThrow();
  expect((await readLabels(book.owner))[0].value).toBe("Newer");
});
it("keeps exact editions and groups separate with overlapping IDs",async()=>{
  const second=reference(book,{...chapter,scanlator:"Second"});
  const third=reference({...book,title:"New edition"},chapter);
  for(const row of [ref,second,third])await saveLabel(row,undefined,row.key,current);
  expect(await readLabels("another")).toEqual([]);
  expect(await readLabels(book.owner,book)).toHaveLength(2);
  const all=await readLabels(book.owner);
  expect(all).toHaveLength(3);
  const remove=all.find(row=>row.key===second.key)!;
  await saveLabel(remove,remove.revision,"",current);
  expect(await readLabels(book.owner,book)).toEqual([expect.objectContaining({key:ref.key})]);
});
it("rechecks the owner and chapter inside the transaction",async()=>{
  let checks=0;
  await expect(saveLabel(ref,undefined,"draft",()=>++checks===1)).rejects.toThrow();
  expect(checks).toBe(2);
  expect(await readLabels(book.owner)).toEqual([]);
});
it("rejects oversized text, blank input and corrupt records",async()=>{
  for(const value of ["a".repeat(161),"  "])await expect(saveLabel(ref,undefined,value,current)).rejects.toThrow();
  await saveLabel(ref,undefined,"Valid",current);
  const db=await new Promise<IDBDatabase>(resolve=>{
    const req=indexedDB.open(labelChannel);req.onsuccess=()=>resolve(req.result);
  });
  db.transaction("labels","readwrite").objectStore("labels").put({...ref,value:"unknown",revision:"test",extra:true});
  db.close();
  await expect(readLabels(book.owner)).rejects.toThrow();
  await expect(saveLabel(ref,"test","",current)).rejects.toThrow();
});

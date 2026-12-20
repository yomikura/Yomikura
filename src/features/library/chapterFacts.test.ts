// @vitest-environment happy-dom
import {expect,it,vi} from "vitest";
import {IDBFactory,IDBKeyRange} from "fake-indexeddb";
import {metadataScope,saveMetadata} from "../../api/suwayomi/libraryMetadata";
import {chapterFacts,hasRun} from "./chapterFacts";
import {decodeRules,matchesRule,type Rule} from "./smartRules";

const libraryId="11111111-1111-4111-8111-111111111111";
const serverBaseUrl="http://localhost:4567";
const backend={key:"library",serverBaseUrl,libraryId,isDemo:false};
const book={id:8,title:"Sample",sourceId:"3",chapters:{totalCount:3},unreadCount:2};
const row=(id:number,chapterNumber=id)=>({
  id,name:"Chapter "+chapterNumber,chapterNumber,sourceOrder:id,pageCount:1,
  mangaId:8,mangaTitle:"Sample",cachedUrls:["local/"+id],pages:["original/"+id],
  libraryId,serverBaseUrl,cacheKey:String(id),cachedAt:1,totalSizeBytes:120,scanlator:"A",
});
const rule:Rule={id:"smart:custom:new",name:"Travel",min:0,idle:0,completed:false,device:false,run:true,gaps:true};
it("requires adjacent saved editions in the same section",()=>{
  expect(hasRun([row(3),row(2)])).toBe(true);
  for(const next of [row(3),row(2,3),row(2,1.5),{...row(2),scanlator:"B"},{...row(2),name:"Vol. 2"}])
    expect(hasRun([row(1),next])).toBe(false);
  expect(hasRun([row(1),row(2),row(2)])).toBe(false);
  for(const invalid of [{id:undefined},{name:undefined},{name:42},{scanlator:3},{pages:[]}]){
    expect(hasRun([row(1),{...row(2),...invalid} as unknown as ReturnType<typeof row>])).toBe(false);
  }
});
it("checks library, edition and complete counts before matching combined rules",async()=>{
  vi.stubGlobal("indexedDB",new IDBFactory());
  vi.stubGlobal("IDBKeyRange",IDBKeyRange);
  try{
    const scope=metadataScope(serverBaseUrl,libraryId);
    const check=(copies=[row(1),row(2)])=>chapterFacts(backend,[book],copies,true,new AbortController().signal);
    const save=(nodes:ReturnType<typeof row>[],overrides={})=>saveMetadata(scope,"manga:8",{manga:{...book,...overrides,chapters:{nodes}}});
    const list=[row(1),row(2),row(3,4)];
    await saveMetadata(metadataScope(serverBaseUrl,"different"),"manga:8",{manga:{...book,chapters:{nodes:list}}});
    expect((await check()).checked).toBe(0);
    for(const nodes of [list.slice(1),[row(1),row(1),row(3)]]){
      await save(nodes);
      expect((await check()).checked).toBe(0);
    }
    await save(list,{sourceId:"5"});
    expect((await check()).checked).toBe(0);
    await save(list);
    const facts=await check();
    expect(facts.checked).toBe(1);
    expect(matchesRule(book,rule,2,0,facts)).toBe(true);
    for(const other of [{libraryId:"other"},{isDemo:true},{cachedUrls:[]},{mangaTitle:"Other"}]){
      const partial=await check([row(1),{...row(2),...other}]);
      expect(matchesRule(book,rule,2,0,partial)).toBe(false);
    }
    await save([row(1),row(2,3),row(3,2)].map(r=>({...r,name:r.id===3?"Volume 2":"Volume 1"})));
    expect(matchesRule(book,rule,2,0,await check())).toBe(true);
    await save([row(1),row(2),row(3)]);
    expect(matchesRule(book,rule,2,0,await check())).toBe(false);
  }finally{vi.unstubAllGlobals()}
});
it("recognizes only explicitly enabled conditions, never permissive malformed data",()=>{
  expect(decodeRules(JSON.stringify([rule]))).toEqual([rule]);
  for(const patch of [{run:1},{gaps:"true"},{run:false},{gaps:null}]){
    expect(decodeRules(JSON.stringify([{...rule,...patch}]))).toBeUndefined();
  }
  expect(matchesRule(book,rule,3,0)).toBe(false);
});

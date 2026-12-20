import {expect,test} from "@playwright/test";
import {createServer} from "node:http";
import {once} from "node:events";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {mockSdk} from "../../src/api/graphql/mockSdk";

test.use({serviceWorkers:"block"});
for(const mode of ["resume","new file","stale suffix"]){
  test("device page after a real socket interruption · "+mode,async({page,baseURL})=>{
    const first=await readFile("public/demo/paper-garden-page.webp");
    const other=await readFile("public/demo/moonlit-courier-page.webp");
    const split=Math.floor(first.length/2);
    const path="/api/v1/manga/42/chapter/1/page/0";
    const requests:Array<{range?:string;match?:string}>=[];
    // A completed socket write does not mean Chrome has delivered a single
    // byte to JS. Cut the real connection only after the app reads the prefix.
    let interrupt:(()=>void)|undefined;
    await page.exposeFunction("prefixReceived",()=>interrupt?.());
    await page.addInitScript(({path,split})=>{
      const original=window.fetch;
      window.fetch=async(...args)=>{
        const result=await original(...args);
        if(result.url!==location.origin+path || result.headers.get("etag")!=='"first"' ||
          result.status!==200 || !result.body)return result;
        const stream=result.body;
        const getReader=stream.getReader.bind(stream);
        Object.defineProperty(stream,"getReader",{value:()=>{
          const reader=getReader();
          const read=reader.read.bind(reader);
          let bytes=0;
          reader.read=async()=>{
            const chunk=await read();
            if(!chunk.done && (bytes+=chunk.value.byteLength)===split)
              void (window as Window & {prefixReceived?:()=>Promise<void>}).prefixReceived?.();
            return chunk;
          };
          return reader;
        }});
        return result;
      };
    },{path,split});
    const server=createServer(async(req,res)=>{
      if(req.url===path){
        requests.push({range:req.headers.range,match:req.headers["if-range"]});
        const headers={"Content-Type":"image/webp","Accept-Ranges":"bytes",ETag:'"first"'};
        if(requests.length===1){
          res.writeHead(200,{...headers,"Content-Length":first.length,"Connection":"close"});
          interrupt=()=>res.socket?.end();
          res.write(first.subarray(0,split));
        }else if(mode==="new file"){
          res.writeHead(200,{...headers,ETag:'"second"',"Content-Length":other.length});
          res.end(other);
        }else{
          res.writeHead(206,{...headers,ETag:mode==="resume"?'"first"':'"changed"',
            "Content-Length":first.length-split,"Content-Range":`bytes ${split}-${first.length-1}/${first.length}`});
          res.end(first.subarray(split));
        }
        return;
      }
      // Serve only this build's static files from the same origin as the fixture.
      const asset=new URL(req.url!,baseURL);
      if(asset.origin!==new URL(baseURL!).origin || req.method!=="GET"){res.writeHead(404);res.end();return}
      try{
        const response=await fetch(asset.pathname==="/manga/42"?new URL("/",baseURL):asset,{redirect:"error"});
        res.writeHead(response.status,{"Content-Type":response.headers.get("content-type")??"application/octet-stream"});
        res.end(Buffer.from(await response.arrayBuffer()));
      }catch{res.destroy()}
    });
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    try{
      const address=server.address();
      if(!address || typeof address==="string")throw Error();
      const origin="http://127.0.0.1:"+address.port;
      const marker="11111111-1111-4111-8111-111111111111";
      await page.addInitScript(({origin,marker})=>{
        localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({[origin]:{marker}}));
        localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
          mockMode:false,serverBaseUrl:origin,connectionStatus:"connected",autoDownloadCount:0,
        }}));
      },{origin,marker});
      const chapter={id:12,mangaId:42,name:"Sample",chapterNumber:1,sourceOrder:1,pageCount:1,
        scanlator:"Group",isDownloaded:false,isRead:false,isBookmarked:false,lastPageRead:0,uploadDate:"123"};
      const base=await mockSdk.GetMangaDetails({id:10001});
      await page.route("**/api/graphql",async route=>{
        const {operationName:name,variables}=route.request().postDataJSON();
        const send=(data:unknown)=>route.fulfill({json:{data}});
        if(name==="YomikuraLibraryIdentity")return send({metas:{nodes:[{key:"yomikura.library.identity.v1",value:marker}]}});
        if(name==="GetMangaDetails")return send({manga:{...base.manga,id:42,initialized:true,title:"Sample book",chapters:{nodes:[chapter]}}});
        if(name==="GetChapter")return send({chapter:{...chapter,manga:{title:"Sample book"}}});
        if(name==="FetchChapterPages")return send({fetchChapterPages:{pages:[path]}});
        const method=(mockSdk as any)[name];
        return send(method?await method(variables):{__typename:"Query"});
      });
      await page.goto(origin+"/manga/42");
      await page.getByRole("button",{name:"Actions for Sample",exact:true}).click();
      await page.getByRole("menuitem",{name:"Save on this device"}).click();
      const rejected=mode==="stale suffix";
      await expect(page.getByRole("button",{name:rejected?"Retry download of Sample":"Remove offline download of Sample"})).toBeVisible({timeout:10000});
      expect(requests).toEqual([{}, {range:"bytes="+split+"-",match:'"first"'}]);
      const stored=await page.evaluate(async()=>{
        const cache=await caches.open("yomikura-page-cache");
        const urls=(await cache.keys()).filter(r=>r.url.includes("__yomi_cache_attempt"));
        return Promise.all(urls.map(async r=>{
          const bytes=await (await cache.match(r))!.arrayBuffer();
          const hash=await crypto.subtle.digest("SHA-256",bytes);
          return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("");
        }));
      });
      expect(stored).toEqual(rejected?[]:[createHash("sha256").update(mode==="resume"?first:other).digest("hex")]);
    }finally{server.closeAllConnections();server.close()}
  });
}

import {afterEach,expect,it,vi} from "vitest";
import {recoverImage} from "./downloadPage";
const url="https://library.example/api/v1/manga/2/chapter/1/page/0";
const tag='"edition-1"';
function response(body:BodyInit,status=200,headers:Record<string,string>={},address=url){
  const result=new Response(body,{status,headers:{"Accept-Ranges":"bytes",ETag:tag,
    "Content-Length":status===200?"8":"5","Content-Type":"image/png",...headers}});
  Object.defineProperty(result,"url",{value:address});
  return result;
}
function dropped(headers:Record<string,string>={}){
  let sent=false;
  return response(new ReadableStream({
    pull(controller){
      if(sent){controller.error(new TypeError("interruption"));return}
      sent=true;
      controller.enqueue(new TextEncoder().encode("abc"));
    },
  }),200,headers);
}
function tail(headers:Record<string,string>={},body="defgh",address=url){
  return response(body,206,{"Content-Range":"bytes 3-7/8",...headers},address);
}
afterEach(()=>vi.unstubAllGlobals());

it("requests only the missing bytes, verifies the attempt, and returns a whole page",async()=>{
  const check=vi.fn(async()=>{});
  const next=vi.fn(async()=>tail());
  vi.stubGlobal("fetch",next);
  const {signal}=new AbortController();
  const result=await recoverImage(url,dropped(),signal,check);
  expect(check).toHaveBeenCalledTimes(2);
  expect(next).toHaveBeenCalledExactlyOnceWith(url,expect.objectContaining({
    headers:{Range:"bytes=3-","If-Range":tag},redirect:"error",cache:"no-store",signal,
  }));
  expect(result.status).toBe(200);
  expect(result.headers.has("content-range")).toBe(false);
  expect(await result.text()).toBe("abcdefgh");
});

it("uses only the full replacement after a fallback 200",async()=>{
  vi.stubGlobal("fetch",async()=>response("new file",200,{ETag:'"new"'}));
  const result=await recoverImage(url,dropped(),new AbortController().signal,async()=>{});
  expect(await result.text()).toBe("new file");
});

it.each([
  ["shifted",()=>tail({"Content-Range":"bytes 2-6/8"})],
  ["total",()=>tail({"Content-Range":"bytes 3-7/9"})],
  ["replaced",()=>tail({ETag:'"edition-2"'})],
  ["weak",()=>tail({ETag:"W/"+tag})],
  ["redirected",()=>tail({},"defgh",url+"?v=2")],
  ["encoded",()=>tail({"Content-Encoding":"gzip"})],
  ["wrong type",()=>tail({"Content-Type":"text/html"})],
  ["multi",()=>tail({"Content-Type":"multipart/byteranges"})],
  ["truncated",()=>tail({},"def")],
  ["padded",()=>tail({},"defghi")],
  ["unsatisfied",()=>response("",416)],
  ["different replacement URL",()=>response("new file",200,{},url+"?other")],
  ["truncated replacement",()=>response("abc",200,{ETag:'"new"'})],
  ["encoded inconsistent replacement",()=>response("abc",200,{"Content-Encoding":"gzip"})],
  ["inconsistent replacement",()=>response("abc",200,{"Content-Length":"3"})],
  ["partial full",()=>response("defgh",200,{"Content-Range":"bytes 3-7/8"})],
] as const)("rejects %s recovery without further requests",async(_,reply)=>{
  const next=vi.fn(reply);
  vi.stubGlobal("fetch",next);
  await expect(recoverImage(url,dropped(),new AbortController().signal,async()=>{})).rejects.toThrow();
  expect(next).toHaveBeenCalledOnce();
});

it.each<Record<string,string>>([{ETag:""},{ETag:"W/"+tag},{"Accept-Ranges":"none"},{"Content-Encoding":"br"},{"Content-Length":"0"},{"Content-Length":"999999999"}])("never resumes an unverifiable original %o",async headers=>{
  const next=vi.fn();
  vi.stubGlobal("fetch",next);
  const result=await recoverImage(url,dropped(headers),new AbortController().signal,async()=>{});
  await expect(result.blob()).rejects.toThrow();
  expect(next).not.toHaveBeenCalled();
});

it("respects cancellation during the ownership check",async()=>{
  const next=vi.fn();
  vi.stubGlobal("fetch",next);
  const controller=new AbortController();
  await expect(recoverImage(url,dropped(),controller.signal,async()=>controller.abort())).rejects.toThrow();
  expect(next).not.toHaveBeenCalled();
});

it.each([200,206])("rechecks ownership after a delayed %i body",async status=>{
  let finish!:()=>void;
  let privateMode=false;
  const body=new ReadableStream({
    start(controller){
      finish=()=>{
        privateMode=true;
        controller.enqueue(new TextEncoder().encode(status===206?"defgh":"abcdefgh"));
        controller.close();
      };
    },
  });
  const next=vi.fn(async()=>response(body,status,status===206?{"Content-Range":"bytes 3-7/8"}:{}));
  vi.stubGlobal("fetch",next);
  const result=recoverImage(url,dropped(),new AbortController().signal,async()=>{
    if(privateMode)throw Error("private");
  });
  await vi.waitFor(()=>expect(body.locked).toBe(true));
  finish();
  await expect(result).rejects.toThrow("private");
  expect(next).toHaveBeenCalledOnce();
});

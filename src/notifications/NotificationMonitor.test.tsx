// @vitest-environment happy-dom
import {act} from "react";
import {MemoryRouter} from "react-router-dom";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {expect,it,vi} from "vitest";
import {render,waitForRender} from "../test/render";
import {useSettingsStore} from "../stores/useSettingsStore";
import {progressBackend} from "../api/suwayomi/backendIdentity";
import {rememberLibrary} from "../api/suwayomi/librarySession";
import {choiceKey,defaults} from "./noticeModel";
import {signal} from "./signal";
import NotificationMonitor from "./NotificationMonitor";

const fixture=vi.hoisted(()=>({
  emit:vi.fn(), verify:vi.fn(), results:vi.fn(), status:vi.fn(),
}));
vi.mock("./delivery",()=>({
  permission:async()=>"granted",permitted:()=>true,mayEnable:()=>true,
  clearAlerts:vi.fn(),sendAlert:fixture.emit,
}));
vi.mock("../stores/useDownloadStore",()=>({useDownloadStore:{subscribe:()=>()=>{}}}));
vi.mock("./actions",()=>({useNotificationActions:()=>{}}));
vi.mock("../api/graphql/client",()=>({createGraphqlClient:()=>({
  GetLibraryUpdateResults:fixture.results,GetLibraryUpdateStatus:fixture.status,
})}));
vi.mock("../api/suwayomi/librarySession",async importOriginal=>({
  ...await importOriginal<typeof import("../api/suwayomi/librarySession")>(),
  assertLibrarySession:fixture.verify,
}));

const server="http://127.0.0.1:45672";
const marker="11111111-1111-4111-8111-111111111111";
const status=(running:boolean,start=1000)=>({
  lastUpdateTimestamp:{timestamp:String(start)},
  libraryUpdateStatus:{jobsInfo:{isRunning:running,totalJobs:1,finishedJobs:running?0:1}},
});

it.each(["done","failure","new run","profile","private","cancelled","replacement","disconnected","mid-report","late success","late failure","late idle failure","late identity","invalid start","fast refresh","unidentified refresh"])(
  "keeps only the same observed library check across a startup connection probe · %s",async variant=>{
    vi.clearAllMocks();
    localStorage.clear();
    const client=new QueryClient();
    const original=useSettingsStore.getState();
    useSettingsStore.setState({mockMode:false,serverBaseUrl:server,hasHydrated:true,
      activeProfileId:"reading",connectionStatus:"connected"});
    rememberLibrary(server,{marker});
    localStorage.setItem(choiceKey,JSON.stringify({...defaults,enabled:true,libraryProgress:true}));
    const backend=progressBackend(server);
    const key=["library-update-status",backend.key,marker];
    const explicit=variant.endsWith("refresh");
    client.setQueryData(key,status(!explicit,variant==="invalid start"?0:1000));
    fixture.results.mockResolvedValue({libraryUpdateStatus:{jobsInfo:{isRunning:false},
      mangaUpdates:[{status:variant==="failure"?"FAILED":"COMPLETE"}]}});
    fixture.status.mockResolvedValue(status(false,variant==="new run"?2000:1000));
    let finish:()=>void=()=>{};
    const held=variant==="mid-report" || variant.startsWith("late");
    fixture.verify.mockResolvedValue(undefined);
    if(variant==="late identity")fixture.verify.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve}));
    else if(held)fixture.results.mockImplementationOnce(()=>new Promise((resolve,reject)=>{
      finish=()=>variant.endsWith("failure")?reject(new Error("late")):resolve({
        libraryUpdateStatus:{jobsInfo:{isRunning:false},mangaUpdates:[]},
      });
    }));
    const view=await render(<MemoryRouter><QueryClientProvider client={client}>
      <NotificationMonitor/>
    </QueryClientProvider></MemoryRouter>);
    try{
      if(explicit){
        signal("watchLibrary",backend);
        if(variant==="unidentified refresh")await act(async()=>useSettingsStore.setState({connectionStatus:"testing"}));
        await act(async()=>{client.setQueryData(key,status(false))});
        await act(async()=>useSettingsStore.setState({connectionStatus:"connected"}));
        expect(fixture.emit.mock.calls.map(([event])=>event.kind)).toEqual(variant==="fast refresh"?["libraryDone"]:[]);
        return;
      }
      await waitForRender(()=>expect(fixture.emit).toHaveBeenCalledWith(expect.objectContaining({kind:"libraryProgress"}),expect.any(String)));
      if(held){
        await act(async()=>{client.setQueryData(key,status(false))});
        expect(fixture.results).toHaveBeenCalledOnce();
        if(variant.startsWith("late")){
          const running=variant==="late success" || variant==="late failure";
          await act(async()=>{client.setQueryData(key,status(running,2000));finish()});
          expect(fixture.emit.mock.calls.map(([event])=>event.kind)).toEqual(
            running?["libraryProgress","libraryProgress"]:["libraryProgress"]);
          expect(fixture.verify).toHaveBeenCalledTimes(variant==="late identity"?1:0);
          return;
        }
      }
      if(variant==="cancelled")signal("closeLibrary",backend);
      await act(async()=>useSettingsStore.setState({connectionStatus:"testing"}));
      await act(async()=>{
        if(variant==="disconnected")useSettingsStore.setState({connectionStatus:"error"});
        if(variant==="profile")useSettingsStore.setState({activeProfileId:"other"});
        if(variant==="private")useSettingsStore.setState({experience:{...original.experience,incognito:true}});
        if(variant==="replacement")rememberLibrary(server,{marker:"22222222-2222-4222-8222-222222222222"});
        client.setQueryData(key,status(false,variant==="new run"?2000:1000));
      });
      if(variant==="private")await act(async()=>useSettingsStore.setState({experience:original.experience}));
      await act(async()=>useSettingsStore.setState({connectionStatus:"connected"}));
      if(held)await act(async()=>finish());
      const expected=variant==="done" || variant==="failure" || held;
      expect(fixture.results).toHaveBeenCalledTimes(held?2:expected?1:0);
      expect(fixture.emit.mock.calls.map(([event])=>event.kind)).toEqual(
        expected?["libraryProgress",variant==="failure"?"libraryError":"libraryDone"]:["libraryProgress"]);
      if(expected)expect(fixture.verify).toHaveBeenCalledWith(server,marker);
    }finally{
      await view.unmount();
      client.clear();
      useSettingsStore.setState(original);
      localStorage.clear();
    }
  },
);

it("only repeats unchanged library progress after a failed delivery or a different run",async()=>{
  vi.clearAllMocks();
  localStorage.clear();
  const client=new QueryClient();
  const original=useSettingsStore.getState();
  useSettingsStore.setState({mockMode:false,serverBaseUrl:server,hasHydrated:true,
    activeProfileId:"reading",connectionStatus:"connected"});
  rememberLibrary(server,{marker});
  localStorage.setItem(choiceKey,JSON.stringify({...defaults,enabled:true,libraryProgress:true,private:false}));
  const backend=progressBackend(server);
  const key=["library-update-status",backend.key,marker];
  client.setQueryData(key,status(true));
  fixture.emit.mockResolvedValueOnce(false).mockResolvedValue(true);
  const view=await render(<QueryClientProvider client={client}><MemoryRouter>
    <NotificationMonitor/>
  </MemoryRouter></QueryClientProvider>);
  const update=async(start:number,done=0,total=1)=>{
    const data=status(true,start);
    Object.assign(data.libraryUpdateStatus.jobsInfo,{finishedJobs:done,totalJobs:total});
    await act(async()=>{client.setQueryData(key,data)});
  };
  try {
    await waitForRender(()=>expect(fixture.emit).toHaveBeenCalledTimes(1));
    await update(1000);
    expect(fixture.emit).toHaveBeenCalledTimes(2);
    await update(1000);
    expect(fixture.emit).toHaveBeenCalledTimes(2);
    await update(1000,1,2);
    expect(fixture.emit).toHaveBeenCalledTimes(3);
    await update(2000,1,2);
    expect(fixture.emit).toHaveBeenCalledTimes(4);
    signal("closeLibrary",backend);
    await update(2000,1,2);
    expect(fixture.emit).toHaveBeenCalledTimes(4);
    signal("watchLibrary",backend);
    await update(2000,1,2);
    expect(fixture.emit).toHaveBeenCalledTimes(5);
  } finally {
    await view.unmount();
    fixture.emit.mockReset();
    client.clear();
    useSettingsStore.setState(original);
    localStorage.clear();
  }
});

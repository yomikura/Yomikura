// @vitest-environment happy-dom
import {act} from "react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {MemoryRouter,useLocation} from "react-router-dom";
import {clearMocks,mockIPC} from "@tauri-apps/api/mocks";
import {useSettingsStore} from "../stores/useSettingsStore";
import {FeedbackProvider} from "../components/ui/FeedbackProvider";
import {render,waitForRender} from "../test/render";
import {arm,consume,retire,useNotificationActions} from "../notifications/actions";
import DesktopLaunch from "./DesktopLaunch";
import {permission,sendAlert,clearAlerts} from "../notifications/delivery";
import {choiceKey,defaults} from "../notifications/noticeModel";

const notify=vi.hoisted(()=>({ready:undefined as (()=>void)|undefined}));
vi.mock("@tauri-apps/api/event",()=>({listen:async(name:string,fn:()=>void)=>{
  if(name==="yomikura-destination-ready")notify.ready=fn;
  return ()=>{notify.ready=undefined};
}}));

beforeEach(()=>{
  useSettingsStore.setState({hasHydrated:true,mockMode:true,serverBaseUrl:"http://127.0.0.1:4567"});
  localStorage.setItem(choiceKey,JSON.stringify({...defaults,enabled:true,background:false}));
});
afterEach(()=>{localStorage.clear();clearMocks()});

function Route(){const path=useLocation();return <output>{path.pathname+path.hash}</output>}

it("passes a discreet typed payload and lets Windows refuse delivery",async()=>{
  const commands:unknown[]=[];
  let access="denied";
  mockIPC((command,args)=>{
    if(command==="notification_permission")return access;
    commands.push([command,args]);
  });
  expect(await permission()).toBe("denied");
  expect(await sendAlert({kind:"downloadDone",server:true})).toBe(false);
  expect(commands).toEqual([]);
  access="default";
  expect(await sendAlert({kind:"downloadDone",server:true})).toBe(true);
  await clearAlerts("server");
  expect(commands).toEqual([
    ["show_system_notification",{kind:"downloadDone",server:true,percent:null,background:false,discreet:true}],
    ["clear_system_notifications",{slot:"server"}],
  ]);
});

it("keeps the chapter open until the reader accepts a toast, then opens the server queue",async()=>{
  let target="backupsettings";
  mockIPC(cmd=>cmd==="take_desktop_destination"?{notification:target}:null);
  const view=await render(<MemoryRouter initialEntries={["/reader/123"]}><FeedbackProvider>
    <DesktopLaunch/><Route/></FeedbackProvider></MemoryRouter>);
  const path=()=>view.container.querySelector("output")?.textContent;
  const click=async(text:string)=>{
    await waitForRender(()=>expect(view.container.querySelector("[data-yomi-confirm]")).toBeTruthy());
    const button=Array.from(view.container.querySelectorAll("button")).find(b=>b.textContent===text);
    await act(async()=>{button!.click()});
  };
  try{
    await click("Stay here");
    expect(path()).toBe("/reader/123");
    target="serverqueue";
    notify.ready!();
    await click("Open");
    await waitForRender(()=>expect(path()).toBe("/downloads#server"));
    target="noticesettings";
    notify.ready!();
    await waitForRender(()=>expect(path()).toBe("/settings/library#system-notifications"));
  }finally{await view.unmount()}
});

it("keeps an open native dialog in front and avoids launching another confirmation",async()=>{
  mockIPC(cmd=>cmd==="take_desktop_destination"?{notification:"downloads"}:null);
  const view=await render(<MemoryRouter initialEntries={["/library"]}><FeedbackProvider>
    <dialog open>Ongoing action</dialog><DesktopLaunch/><Route/></FeedbackProvider></MemoryRouter>);
  try{
    await waitForRender(()=>expect(view.container.textContent).toContain("Finish this dialog"));
    expect(view.container.querySelector("[data-yomi-confirm]")).toBeNull();
    expect(view.container.querySelector("output")?.textContent).toBe("/library");
  }finally{await view.unmount()}
});

function Consumer(){
  useNotificationActions();
  return <Route/>;
}

it("asks before leaving a reader under a subfolder",async()=>{
  mockIPC(()=>undefined);
  const view=await render(<MemoryRouter basename="/books" initialEntries={["/books/reader/22"]}>
    <FeedbackProvider><Consumer/></FeedbackProvider></MemoryRouter>);
  const trigger=()=>window.dispatchEvent(new CustomEvent("yomikura:toast-action",{detail:{token:"local",action:"read"}}));
  try{
    arm("device",{name:"read",run:async()=>"/reader/10"},"local",()=>true);
    await act(async()=>{trigger()});
    await waitForRender(()=>expect(view.container.querySelector("[data-yomi-confirm]")).toBeTruthy());
    const stay=Array.from(view.container.querySelectorAll("button")).find(b=>b.textContent==="Stay here")!;
    await act(async()=>{stay.click()});
    expect(view.container.querySelector("output")?.textContent).toBe("/reader/22");
  }finally{retire();await view.unmount()}
});

it("a failed replacement keeps the previous action usable exactly once",async()=>{
  let fail=false;
  let token="";
  localStorage.setItem(choiceKey,JSON.stringify({...defaults,enabled:true,background:false,private:false}));
  mockIPC((command,args)=>{
    if(command==="notification_permission")return "granted";
    if(command==="show_system_notification"){
      if(fail)throw Error("fixture");
      token=(args as {extra:{token:string}}).extra.token;
    }
  });
  const task={name:"read" as const,run:async()=>"/reader/10"};
  expect(await sendAlert({kind:"downloadDone",task})).toBe(true);
  localStorage.removeItem("yomikura-alert-stamp:device");
  fail=true;
  expect(await sendAlert({kind:"downloadDone",task})).toBe(false);
  expect(await consume(token,"read")).toBe("/reader/10");
  expect(await consume(token,"read")).toBeUndefined();
});

it("new activity or a changed owner makes a previous action inert",async()=>{
  const task={name:"pause" as const,run:async()=>"paused"};
  arm("device",task,"old",()=>true);
  arm("device",task,"next",()=>false);
  expect(await consume("old","pause")).toBeUndefined();
  expect(await consume("next","pause")).toBeUndefined();
  expect(await consume("","pause")).toBeUndefined();
});

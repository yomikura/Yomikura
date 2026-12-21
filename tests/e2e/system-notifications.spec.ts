import {test,expect,type Page} from "@playwright/test";

const key="yomikura-system-notifications-v1";
async function open(page:Page){
  await page.addInitScript(()=>{
    if(!localStorage.getItem("yomikura-settings"))localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      mockMode:true,activeProfileId:"default",connectionStatus:"connected",serverBaseUrl:"http://127.0.0.1:4567",themeMode:"dark",
      experience:{incognito:false,privacyCurtain:false,chapterNotices:{enabled:false,quietFrom:"",quietUntil:""}}
    }}));
  });
  await page.route("**/api/graphql",route=>route.abort());
  await page.goto("/settings/library#system-notifications");
  await expect(page.getByRole("heading",{name:"System notifications"})).toBeVisible({timeout:12000});
  await page.evaluate(async()=>{await navigator.serviceWorker.ready});
}
async function alerts(page:Page){
  return page.evaluate(async()=> (await (await navigator.serviceWorker.ready).getNotifications())
    .map(n=>({title:n.title,tag:n.tag,body:n.body,slot:n.data.slot,icon:n.icon})));
}

test("system notifications are opt-in and revoking the app toggle removes the test alert",async({page,context,baseURL},info)=>{
  await context.grantPermissions(["notifications"],{origin:baseURL});
  await open(page);
  expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
  const enable=page.getByRole("button",{name:"Enable notifications"});
  await enable.click();
  await expect(page.getByRole("checkbox",{name:"Only when away"})).toBeChecked();
  await expect(page.getByRole("checkbox",{name:"Hide activity details"})).toBeChecked();
  await page.getByRole("button",{name:"Send test"}).click();
  await expect(page.getByText(/Sent to the system/)).toBeVisible();
  await expect.poll(()=>alerts(page)).toEqual([expect.objectContaining({title:"Yomikura",tag:"yomikura.test",slot:"test",icon:expect.stringContaining("yomikura-logo.png")})]);
  await page.screenshot({path:info.outputPath("notifications.png")});
  await page.getByRole("button",{name:"Turn off",exact:true}).click();
  await expect.poll(()=>alerts(page)).toEqual([]);
});

test("blocked permission never prompts during startup",async({page,context})=>{
  await context.grantPermissions([]);
  await open(page);
  await expect(page.getByRole("button",{name:"Enable notifications"})).toBeDisabled();
  await expect(page.getByText("Blocked by the system")).toBeVisible();
});

test("background-only alerts respect other focused windows and shared Incognito",async({page,context,baseURL})=>{
  await context.grantPermissions(["notifications"],{origin:baseURL});
  await open(page);
  await page.getByRole("button",{name:"Enable notifications"}).click();
  await page.getByRole("checkbox",{name:"Download progress"}).check();
  await page.getByRole("checkbox",{name:"Hide activity details"}).uncheck();
  const cdp=await context.newCDPSession(page);
  await cdp.send("Emulation.setFocusEmulationEnabled",{enabled:false});
  const peer=await context.newPage();
  await peer.goto(baseURL+"/library");
  await peer.evaluate(async()=>{await navigator.serviceWorker.ready});
  await expect(peer.getByRole("button",{name:"Activity",exact:true})).toBeVisible();
  const allWindowsAway=()=>page.evaluate(async()=>{
    const worker=(await navigator.serviceWorker.ready).active!;
    const c=new MessageChannel();
    return new Promise<boolean>(resolve=>{
      c.port1.onmessage=e=>{c.port1.close();resolve(e.data.away===true)};
      worker.postMessage({type:"yomikura-away"},[c.port2]);
    });
  });
  const failBackup=()=>page.evaluate(()=>window.dispatchEvent(new CustomEvent("yomikura:notification-signal",
    {detail:{kind:"backup",backend:{key:JSON.stringify(["demo","http://127.0.0.1:4567"])}}})));

  // Wait for both WindowClients before exercising the cross-window gate.
  await expect.poll(()=>peer.evaluate(()=>document.hasFocus())).toBe(true);
  await expect.poll(()=>page.evaluate(()=>document.hasFocus())).toBe(false);
  await expect.poll(allWindowsAway).toBe(false);
  await failBackup();
  await page.evaluate(()=>navigator.locks.request("yomikura-system-alerts",()=>undefined));
  expect(await alerts(page)).toHaveLength(0);
  expect(await page.evaluate(()=>localStorage.getItem("yomikura-alert-stamp:backup"))).toBeNull();

  // Transfer focus to a separate, non-app tab before closing the foreground
  // client. Navigating that client to about:blank can inherit the old origin.
  const away=await context.newPage();
  await away.bringToFront();
  await peer.close();
  await expect.poll(()=>page.evaluate(()=>document.hasFocus())).toBe(false);
  await expect.poll(allWindowsAway).toBe(true);
  await failBackup();
  // Confirm delivery has finished before asking Chrome to enumerate its OS-backed
  // notifications. The stamp is written after showNotification resolves.
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem("yomikura-alert-stamp:backup"))).not.toBeNull();
  await expect.poll(()=>alerts(page)).toEqual([expect.objectContaining({slot:"backup",body:"A backup needs attention."})]);
  await page.evaluate(()=>{
    const state=JSON.parse(localStorage.getItem("yomikura-settings")!);
    state.state.experience.incognito=true;
    localStorage.setItem("yomikura-settings",JSON.stringify(state));
    window.dispatchEvent(new StorageEvent("storage",{key:"yomikura-settings"}));
  });
  await expect.poll(()=>alerts(page)).toEqual([]);
});

test("a pending permission reply cannot re-enable notifications after another window disables them",async({page,context,baseURL})=>{
  await context.grantPermissions(["notifications"],{origin:baseURL});
  await open(page);
  await page.evaluate(()=>{
    Notification.requestPermission=()=>new Promise(resolve=>{
      window.addEventListener("finish-prompt",()=>resolve("granted"),{once:true});
    });
  });
  const enable=page.getByRole("button",{name:"Enable notifications"});
  await enable.click();
  await expect(enable).toBeDisabled();
  await page.evaluate(k=>{
    localStorage.setItem(k,JSON.stringify({enabled:false}));
    window.dispatchEvent(new StorageEvent("storage",{key:k}));
    window.dispatchEvent(new Event("finish-prompt"));
  },key);
  await expect(enable).toBeEnabled();
  expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!).enabled,key)).toBe(false);
});

for (const away of [false,true]) test("a real browser save replaces partial progress with a single verified result, away="+away,async({page,context,baseURL})=>{
  await context.grantPermissions(["notifications"],{origin:baseURL});
  await open(page);
  await page.getByRole("button",{name:"Enable notifications"}).click();
  await page.getByRole("checkbox",{name:"Download progress"}).check();
  if(!away)await page.getByRole("checkbox",{name:"Only when away"}).uncheck();
  await page.getByRole("checkbox",{name:"Hide activity details"}).uncheck();
  await page.addInitScript(()=>{
    const original=window.fetch.bind(window);
    const held=new Promise<void>(resolve=>window.addEventListener("release-download",()=>resolve(),{once:true}));
    window.fetch=async(input,init)=>{
      const url=input instanceof Request ? input.url : String(input);
      if(url.endsWith("/demo/paper-garden-page.webp"))await held;
      return original(input,init);
    };
  });
  await page.goto("/manga/10001");
  await page.getByRole("button",{name:"Save Chapter 1: The Journey Begins for offline reading"}).click();
  try{
    await expect(page.getByRole("button",{name:/^Cancel download of Chapter 1/})).toHaveAccessibleDescription("1 / 2");
    if(away){
      expect(await alerts(page)).toEqual([]);
      const cdp=await context.newCDPSession(page);
      await cdp.send("Emulation.setFocusEmulationEnabled",{enabled:false});
      const other=await context.newPage();
      await other.bringToFront();
      await expect.poll(()=>page.evaluate(()=>document.hasFocus())).toBe(false);
    }else{
      // Chrome can hold an enumeration while a tagged OS notification
      // is being replaced. Wait for the measured delivery, then verify
      // the actual notification. Keep both inside one polling deadline.
      await expect.poll(async()=>{
        const delivered=await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-alert-stamp:device")??"null")?.measured);
        return delivered ? alerts(page) : [];
      }).toEqual([expect.objectContaining({tag:"yomikura.device",body:"Saving on this device · 50% · 1 of 2 pages"})]);
    }
  }finally{
    await page.evaluate(()=>window.dispatchEvent(new Event("release-download")));
  }
  await expect(page.getByRole("button",{name:"Saved in this browser",exact:true})).toBeVisible();
  await expect.poll(async()=>{
    const delivered=await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-alert-stamp:device")??"null")?.signature);
    return delivered===JSON.stringify(["downloadDone",null]) ? alerts(page) : [];
  }).toEqual([expect.objectContaining({tag:"yomikura.device",body:"Download saved on this device."})]);
});

test("an older window cannot clear the current profile's alert on unrelated writes",async({page,context,baseURL})=>{
  await context.grantPermissions(["notifications"],{origin:baseURL});
  await open(page);
  await page.getByRole("button",{name:"Enable notifications"}).click();
  const newer=await context.newPage();
  await newer.goto("/settings/library#system-notifications");
  await newer.evaluate(()=>{
    const stored=JSON.parse(localStorage.getItem("yomikura-settings")!);
    stored.state.activeProfileId="next";
    stored.state.profiles=[{name:"Next",url:stored.state.serverBaseUrl,id:"next"}];
    localStorage.setItem("yomikura-settings",JSON.stringify(stored));
  });
  await newer.reload();
  await newer.getByRole("button",{name:"Send test"}).click();
  await expect(newer.getByText(/Sent to the system/)).toBeVisible();
  await newer.evaluate(()=>localStorage.setItem("unrelated","new"));
  await page.waitForTimeout(400);
  await expect.poll(()=>alerts(newer)).toEqual([expect.objectContaining({slot:"test"})]);
});

test("worker notification clicks accept fixed destinations and ignore supplied URLs",async({page,context,baseURL})=>{
  await context.grantPermissions(["notifications"],{origin:baseURL});
  await open(page);
  const result=await context.serviceWorkers()[0].evaluate(async()=>{
    // Emulate the browser activation boundary. Do not open live windows in a test.
    const worker=globalThis as unknown as {
      clients:{matchAll:()=>Promise<unknown[]>;openWindow:(url:string)=>Promise<void>};
      registration:{scope:string};
    };
    const log:string[]=[];
    const scope=worker.registration.scope;
    const clients=worker.clients;
    const oldOpen=clients.openWindow,oldMatch=clients.matchAll;
    try{
      clients.openWindow=async url=>{log.push(url)};
      clients.matchAll=async()=>[{url:scope+"updates",focus:()=>log.push("focus")}];
      for(const slot of ["library","chapters","server","device","sync","backup","test","../private","invalid-tag"]){
        const event=new Event("notificationclick");
        let finished:Promise<unknown>|undefined;
        Object.assign(event,{
          notification:{tag:slot==="invalid-tag"?"yomikura.library":"yomikura."+slot,
            data:{slot:slot==="invalid-tag"?"server":slot,url:"https://example.org/"},close:()=>{}},
          waitUntil:(p:Promise<unknown>)=>{finished=p},
        });
        dispatchEvent(event);
        await finished;
      }
      return log;
    }finally{clients.openWindow=oldOpen;clients.matchAll=oldMatch}
  });
  expect(result).toEqual(["focus","focus",...["downloads#server","downloads","library","settings/backup","settings/library#system-notifications"].map(s=>baseURL+"/"+s)]);
});

test("device quiet hours block even a test alert and a disabled category stays silent",async({page,context,baseURL})=>{
  await context.grantPermissions(["notifications"],{origin:baseURL});
  await open(page);
  await page.getByRole("button",{name:"Enable notifications"}).click();
  await page.getByRole("checkbox",{name:"Only when away"}).uncheck();
  await page.getByRole("checkbox",{name:"Backup failures"}).uncheck();
  const emit=(kind:string)=>page.evaluate(kind=>window.dispatchEvent(new CustomEvent("yomikura:notification-signal",
    {detail:{kind,backend:{key:JSON.stringify(["demo","http://127.0.0.1:4567"])}}})),kind);
  await emit("backup");
  await emit("sync");
  await expect.poll(()=>alerts(page)).toEqual([expect.objectContaining({slot:"sync"})]);
  const hr=await page.evaluate(()=>new Date().getHours());
  await page.getByLabel("Quiet hours start").fill(String((hr+23)%24).padStart(2,"0")+":00");
  await page.getByLabel("Quiet hours end").fill(String((hr+2)%24).padStart(2,"0")+":00");
  await page.getByRole("button",{name:"Send test"}).click();
  await expect(page.getByText(/Could not send/)).toBeVisible();
  await expect.poll(()=>alerts(page)).toEqual([]);
});

test("notification pause and read target the live transfer and the saved chapter",async({page,context,baseURL})=>{
  await context.grantPermissions(["notifications"],{origin:baseURL});
  await open(page);
  await page.getByRole("button",{name:"Enable notifications"}).click();
  await page.getByRole("checkbox",{name:"Only when away"}).uncheck();
  await page.getByRole("checkbox",{name:"Hide activity details"}).uncheck();
  await page.getByRole("checkbox",{name:"Show cover art"}).check();
  await page.getByRole("checkbox",{name:"Download progress"}).check();
  await page.addInitScript(()=>{
    const original=window.fetch.bind(window);
    let hold=true;
    window.addEventListener("allow-save",()=>{hold=false});
    window.fetch=async(input,init)=>{
      if(hold && String(input).endsWith("paper-garden-page.webp"))
        await new Promise<void>((resolve,reject)=>{
          window.addEventListener("allow-save",()=>resolve(),{once:true});
          init?.signal?.addEventListener("abort",()=>reject(new DOMException("Stopped","AbortError")),{once:true});
        });
      return original(input,init);
    };
  });
  await page.goto("/manga/10001");
  const action=async(name:string)=>{
    await context.serviceWorkers()[0].evaluate(async action=>{
      const sw=globalThis as any;
      const [notification]=await sw.registration.getNotifications({tag:"yomikura.device"});
      if(!notification.actions.some((a:any)=>a.action===action))throw Error("Missing action "+action);
      // Chrome requires a genuine OS gesture to focus a client. Keep message delivery real.
      const focus=sw.WindowClient.prototype.focus;
      sw.WindowClient.prototype.focus=async function(){return this};
      try{
        let task;
        dispatchEvent(Object.assign(new Event("notificationclick"),{notification,action,waitUntil:(p:Promise<void>)=>task=p}));
        await task;
      }finally{sw.WindowClient.prototype.focus=focus}
    },name);
  };
  await page.getByRole("button",{name:"Save Chapter 1: The Journey Begins for offline reading"}).click();
  await expect.poll(()=>alerts(page)).toEqual([expect.objectContaining({body:"Saving on this device · 50% · 1 of 2 pages"})]);
  await action("pause");
  await expect(page.getByText("Downloads paused.",{exact:true})).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new Event("allow-save")));
  await page.getByRole("link",{name:"Paused",exact:true}).click();
  await page.getByRole("button",{name:/^Resume/}).first().click();
  await expect.poll(()=>alerts(page)).toEqual([expect.objectContaining({body:"Download saved on this device.",icon:expect.stringContaining("data:image/png")})]);
  await action("read");
  await expect(page).toHaveURL(/\/reader\/\d+$/);
});

test("a saved opt-in with reset browser permission can be recovered without toggling it off",async({page,context})=>{
  await context.clearPermissions();
  await page.addInitScript(k=>localStorage.setItem(k,JSON.stringify({enabled:true})),key);
  await open(page);
  await expect(page.getByText("Browser permission required")).toBeVisible();
  await expect(page.getByRole("button",{name:"Allow in browser"})).toBeEnabled();
  await expect(page.getByRole("button",{name:"Turn off",exact:true})).toBeEnabled();
});

import {test,expect,type Page} from "@playwright/test";
import {mockSdk} from "../../src/api/graphql/mockSdk";

const denied = {data:null,errors:[{message:"Exception while fetching data (/categories) : Unauthorized"}]};
const about = {name:"Suwayomi-Server",version:"v2.4.2373"};
const button = (page:Page,name:string) => page.getByRole("button",{name,exact:true});

async function setup(page:Page, base:string, path:string, first=false, language="en") {
  const address = base + path;
  if(!first) await page.addInitScript(({url,language})=>{
    if(localStorage.getItem("yomikura-settings")) return;
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      language,activeProfileId:"one",mockMode:false,serverBaseUrl:url,profiles:[
        {id:"one",name:"Reading",url},{id:"two",name:"Elsewhere",url:url+"/other"}],
    }}));
  },{url:address,language});
  const state = {identityReads:0,failRead:false,version:about.version,issued:0,renewals:0,expired:false,down:false,reject:false,wrong:0,successes:0,attempts:0};
  await page.route("**/api/graphql",async route=>{
    const req = route.request(), body = req.postDataJSON();
    const op = body.operationName ?? /(?:query|mutation)\s+(\w+)/.exec(body.query)?.[1];
    const reply = (data:unknown)=>route.fulfill({json:{data}});
    const auth = await req.headerValue("authorization");
    if(req.url()!==address+"/api/graphql"){
      if(auth || op==="LibraryLogin" || op==="RenewLibraryLogin")state.wrong++;
      return route.abort();
    }
    if(op==="DetectHostedLibrary" || op==="LibraryLoginServer")return reply({aboutServer:{...about,version:state.version}});
    if(op==="LibraryLogin") {
      state.issued++;
      return reply({login:{accessToken:"fixture-access",refreshToken:"fixture-refresh"}});
    }
    if(op==="RenewLibraryLogin"){
      state.renewals++;
      if(state.down)return route.fulfill({status:503,body:"Offline"});
      if(state.reject)return route.fulfill({json:{errors:[{message:"Exception while fetching data (/refreshToken) : The Token’s Signature resulted invalid when verified"}]}});
      state.expired=false;
      return reply({refreshToken:{accessToken:"fixture-renewed"}});
    }
    if(op==="ConnectionTest"){
      state.attempts++;
      return reply({__typename:"Query",aboutServer:about});
    }
    if(!auth || state.expired)return route.fulfill({json:denied});
    if(op==="YomikuraProtectedLibrary")return reply({categories:{nodes:[]}});
    if(op==="YomikuraLibraryIdentity"){
      state.identityReads++;
      if(state.failRead){
        state.failRead=false;
        return route.fulfill({status:503,body:"Try later"});
      }
      state.successes++;
    }
    const method=(mockSdk as any)[op];
    return reply(method ? await method(body.variables??{}) : {__typename:"Query"});
  });
  await page.goto(first?"/library":"/settings/connection");
  if(first){
    await button(page,"Continue").click();
    await expect(page.getByText("Suwayomi detected at this address")).toBeVisible();
    await button(page,"Connect to library").click();
  }else {
    const panel=page.locator("#library-login-summary");
    const copy=(await import("../../src/locales/profiles/profiles-"+language)).default;
    await expect(panel).toHaveText(copy.loginHeading);
    if (!await panel.evaluate(el=>el.parentElement?.hasAttribute("open"))) await panel.click();
  }
  return state;
}
async function signIn(page:Page){
  await page.getByLabel("Server username").fill("test-reader");
  await page.getByLabel("Server password").fill("fixture-password");
  await button(page,"Sign in to Suwayomi").click();
}
test("hosted login works from first setup and never persists the login",async({page,baseURL})=>{
  const state=await setup(page,baseURL!,"",true);
  await signIn(page);
  await expect(page.getByRole("heading",{name:"You’re all set."})).toBeVisible();
  expect(state.successes).toBeGreaterThan(0);
  expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toMatch(/fixture-(access|refresh|password)/);
  await button(page,"Open my reading room").click();
  await expect(page.getByRole("heading",{name:"Library",exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole("link",{name:"Sign in",exact:true})).toBeVisible();
});
test("UI Login survives a transient refresh failure, renews on retry and ends on rejection",async({page,baseURL})=>{
  const state=await setup(page,baseURL!,"/library-api");
  await signIn(page);
  const out=button(page,"Sign out of Suwayomi");
  await expect(out).toBeVisible();
  await expect(page.locator("#connection-test")).toBeEnabled();
  state.expired=true;
  state.down=true;
  await page.locator("#connection-test").click();
  await expect(page.locator("#connection-test")).toBeEnabled();
  await expect(out).toBeVisible();
  expect(state.renewals).toBeGreaterThan(0);
  state.down=false;
  await page.locator("#connection-test").click();
  await expect.poll(()=>state.renewals).toBeGreaterThan(1);
  await expect(page.locator("#connection-test")).toBeEnabled();
  await expect(out).toBeVisible();
  state.expired=true;
  state.reject=true;
  await page.locator("#connection-test").click();
  await expect(button(page,"Sign in to Suwayomi")).toBeVisible();
  expect(state.wrong).toBe(0);
});
test("unknown UI login version never receives a login request",async({page,baseURL})=>{
  const state=await setup(page,baseURL!,"/proxy");
  state.version="3.0.0";
  await signIn(page);
  await expect(page.getByText(/UI Login needs a supported/).first()).toBeVisible();
  expect(state.issued).toBe(0);
});
test("profile overwrite applies the address and active ID together and drops session fields",async({page,baseURL})=>{
  const state=await setup(page,baseURL!,"/home");
  await signIn(page);
  await expect(button(page,"Sign out of Suwayomi")).toBeVisible();
  await page.locator('input[type=file][accept=".json"]').first().setInputFiles({name:"profiles.json",
    mimeType:"application/json",buffer:Buffer.from(JSON.stringify([{id:"one",url:baseURL+"/home/other/",name:"New",session:"ignore"}]))});
  await button(page,"Review overwrite").click();
  await button(page,"Overwrite profiles").click();
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.serverBaseUrl)).toBe(baseURL+"/home/other");
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.profiles)).toEqual([{id:"one",url:baseURL+"/home/other",name:"New"}]);
  await expect(button(page,"Sign out of Suwayomi")).toHaveCount(0);
  expect(state.wrong).toBe(0);
});

test("a single read retry includes identity checks and stays on this profile",async({page,baseURL})=>{
  const state=await setup(page,baseURL!,"/slow");
  await signIn(page);
  await expect(button(page,"Sign out of Suwayomi")).toBeVisible();
  await page.getByLabel("Connection check timeout").selectOption("20");
  const retry=page.getByLabel("Retry a failed connection check once");
  await retry.check();
  state.failRead=true;
  const before=state.identityReads;
  await page.locator("#connection-test").click();
  await expect.poll(()=>state.identityReads).toBeGreaterThanOrEqual(before+2);
  await expect(page.locator("#connection-test")).toBeEnabled();
  await button(page,"Switch Server").click();
  await expect(retry).not.toBeChecked();
  await expect(page.getByLabel("Connection check timeout")).toHaveValue("5");
  await button(page,"Switch Server").click();
  await expect(retry).toBeChecked();
  await expect(page.getByLabel("Connection check timeout")).toHaveValue("20");
  expect(state.wrong).toBe(0);
});

test("switching profiles during sign-in discards its reply before verification",async({page,baseURL})=>{
  const state=await setup(page,baseURL!,"/pending");
  let release!:()=>void;
  const pending = new Promise<void>(resolve=>{ release=resolve; });
  let waiting=false;
  await page.route("**/pending/api/graphql",async route=>{
    if(route.request().postDataJSON().operationName!=="LibraryLogin")return route.fallback();
    waiting=true;
    await pending;
    await route.fallback();
  });
  await signIn(page);
  await expect.poll(()=>waiting).toBeTruthy();
  await button(page,"Switch Server").click();
  release();
  await expect.poll(()=>state.issued).toBe(1);
  await button(page,"Switch Server").click();
  await expect(page.locator("#connection-test")).toBeEnabled();
  expect(state.successes).toBe(0);
  expect(state.wrong).toBe(0);
});

test("explicit address comparison reads one marker without sending sign-in or changing the active profile", async ({page,baseURL})=>{
  await setup(page,baseURL!,"/primary");
  await signIn(page);
  await expect(button(page,"Sign out of Suwayomi")).toBeVisible();
  const seen:string[]=[];
  let marker="11111111-1111-4111-8111-111111111111";
  await page.context().addCookies([{name:"fixture",value:"test",url:baseURL!}]);
  await page.route("**/alternate/api/graphql",async route=>{
    const request=route.request();
    expect(await request.headerValue("cookie")).toBeNull();
    expect(await request.headerValue("authorization")).toBeNull();
    seen.push(request.postDataJSON().operationName);
    await route.fulfill({json:{data:{metas:{nodes:[{key:"yomikura.library.identity.v1",value:marker}]}}}});
  });
  await page.getByText("Compare another address",{exact:true}).click();
  await page.getByLabel("Alternate server address").fill(baseURL+"/alternate/");
  const compare=button(page,"Compare library markers");
  await compare.click();
  await expect(page.getByText(/The markers match/)).toBeVisible();
  marker="22222222-2222-4222-8222-222222222222";
  await compare.click();
  await expect(page.getByText(/Different library marker/)).toBeVisible();
  expect(seen).toEqual(["YomikuraLibraryIdentity","YomikuraLibraryIdentity"]);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.serverBaseUrl)).toBe(baseURL+"/primary");
});

test("cancelled profile replacement keeps the current address and session",async({page,baseURL})=>{
  await setup(page,baseURL!,"/original");
  await signIn(page);
  await expect(button(page,"Sign out of Suwayomi")).toBeVisible();
  await page.locator('input[type=file][accept=".json"]').first().setInputFiles({name:"profiles.json",
    mimeType:"application/json",buffer:Buffer.from(JSON.stringify([{id:"one",url:baseURL+"/other/",name:"Different"}]))});
  await button(page,"Review overwrite").click();
  await button(page,"Cancel").click();
  await expect(button(page,"Sign out of Suwayomi")).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.serverBaseUrl)).toBe(baseURL+"/original");
});

test("compact setup keeps the login form reachable and shows the selected server",async({page,baseURL},info)=>{
  await page.setViewportSize({width:375,height:700});
  await setup(page,baseURL!,"",true);
  const panel=page.locator("#library-login");
  await expect(page.getByLabel("Server address")).toHaveValue(baseURL!);
  await expect(page.getByText("Sign in to open this library.",{exact:true})).toBeVisible();
  await expect(button(page,"Retry connection")).toBeVisible();
  await expect(panel).toBeVisible();
  const submit=button(page,"Sign in to Suwayomi");
  await submit.scrollIntoViewIfNeeded();
  await expect(submit).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({path:info.outputPath("connection-mobile.png")});
});

for (const method of ["Escape", "Cancel", "outside", "Enter", "merge"]) {
  test("profile import only reviews replacement on explicit choice · " + method, async ({page,baseURL})=>{
    await page.setViewportSize({width:1024,height:768});
    const state = await setup(page,baseURL!,"/original");
    const picker=page.locator('input[type=file][accept=".json"]').first();
    const profiles=()=>page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.profiles);
    const before=await profiles();
    await picker.focus();
    await picker.setInputFiles({name:"profiles.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify([
      {id:"three",url:baseURL+"/new",name:"Third"},
    ]))});
    const dialog=page.getByRole("alertdialog",{name:"Import server profiles"});
    await expect(dialog).toBeVisible();
    if (method==="Escape") await page.keyboard.press("Escape");
    if (method==="Enter") await page.keyboard.press("Enter");
    if (method==="Cancel") await button(page,"Cancel").click();
    if (method==="outside") await page.locator(".yomi-dialog-backdrop").click({position:{x:2,y:2}});
    if (method==="merge") await button(page,"Merge profiles").click();
    await expect(dialog).toHaveCount(0);
    await expect(picker).toBeFocused();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect(await profiles()).toEqual(method==="merge"?[...before,{id:"three",name:"Third",url:baseURL+"/new"}]:before);
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.serverBaseUrl)).toBe(baseURL+"/original");
    expect(state.wrong).toBe(0);
  });
}

for (const language of ["en","es","fr","de","ja","pt","zh","ru","it","ko"]) {
  test("profile replacement requires explicit review and preserves the selected library · "+language, async ({page,baseURL}, info)=>{
    const copy: typeof import("../../src/locales/profiles/profiles-en").default = (await import("../../src/locales/profiles/profiles-"+language)).default;
    await page.setViewportSize({width:1024,height:768});
    await page.addInitScript(({language,url})=>localStorage.setItem("yomikura-settings",JSON.stringify({
      version:0,state:{language,activeProfileId:"one",serverBaseUrl:url,mockMode:false,
        profiles:[{id:"one",name:"Reading",url}]}
    })),{language,url:baseURL+"/original"});
    await page.route("**/api/graphql",route=>route.abort());
    await page.goto("/settings/connection");
    const picker=page.getByLabel(copy.importFile,{exact:true});
    await picker.focus();
    await picker.setInputFiles({name:"profiles.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify([
      {id:"other",url:baseURL+"/new",name:"Third"},
    ]))});
    const dialog=page.getByRole("alertdialog",{name:copy.title,exact:true});
    await expect(dialog.getByRole("button").first()).toBeFocused();
    await expect(dialog.getByRole("button")).toHaveCount(3);
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    if(["de","ja","ru"].includes(language)) await page.screenshot({path:info.outputPath("profiles-"+language+".png")});
    await button(page,copy.review).press("Enter");
    const next=page.getByRole("alertdialog",{name:copy.overwriteTitle,exact:true});
    await expect(next).toContainText(baseURL+"/new");
    await expect(next.getByRole("button").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(picker).toBeFocused();
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.serverBaseUrl)).toBe(baseURL+"/original");
  });
}

// Simulate a second interaction changing this profile after the review opened.
for (const replace of [false, true]) test("a changed profile invalidates pending import · replace=" + replace, async ({page, baseURL}) => {
  const state = await setup(page, baseURL!, "/original");
  const picker = page.getByLabel("Import Profiles", { exact: true });
  await picker.setInputFiles({
    name: "profiles.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify([{id: "three", name: "Third", url: baseURL + "/new"}])),
  });
  if (replace) await button(page, "Review overwrite").click();
  const apply = button(page, replace ? "Overwrite profiles" : "Merge profiles");
  await expect(apply).toBeVisible();
  await page.locator("#connection-timeout").selectOption("20");
  await apply.click();
  await expect(page.getByText("Profiles changed. Review the import again.", { exact:true })).toBeVisible();
  const stored = await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state);
  expect(stored.activeProfileId).toBe("one");
  expect(stored.serverBaseUrl).toBe(baseURL + "/original");
  expect(stored.profiles.map((profile:{id:string})=>profile.id)).toEqual(["one","two"]);
  expect(stored.profiles[0].probeSeconds).toBe(20);
  expect(state.wrong).toBe(0);
});

test("closing profile review respects a newer focus target", async ({ page, baseURL }) => {
  await setup(page, baseURL!, "/original");
  const picker = page.getByLabel("Import Profiles", {exact:true});
  await picker.focus();
  await picker.setInputFiles({
    name: "profiles.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify([{id: "three", name: "Third", url: baseURL + "/new"}])),
  });
  const dialog = page.getByRole("alertdialog");
  const cancel = dialog.getByRole("button", {name:"Cancel",exact:true});
  await expect(cancel).toBeFocused();
  const focus = await cancel.evaluate(async node => {
    const target = document.querySelector<HTMLSelectElement>("#connection-timeout")!;
    const removed = new Promise<void>(resolve => {
      const watch = new MutationObserver(() => {
        if (node.isConnected) return;
        watch.disconnect();
        target.focus();
        resolve();
      });
      watch.observe(document.body, {childList:true,subtree:true});
    });
    node.click();
    await removed;
    // Drain the deferred focus return queued by the click handler.
    await new Promise(resolve=>setTimeout(resolve,0));
    return document.activeElement === target;
  });
  expect(focus).toBe(true);
  await expect(dialog).toHaveCount(0);
});

for (const language of ["en","de","es","fr","it","pt","ru","ja","ko","zh"]) {
  test("protected library login keeps focus and sends no credentials to an unsupported server · "+language,async({page,baseURL},info)=>{
    const copy:typeof import("../../src/locales/profiles/profiles-en").default=(await import("../../src/locales/profiles/profiles-"+language)).default;
    await page.setViewportSize({width:1024,height:768});
    const state=await setup(page,baseURL!,"/proxy",false,language);
    state.version="3.0.0";
    let probes=0;
    let release!:()=>void;
    const held=new Promise<void>(resolve=>{release=resolve});
    await page.route("**/proxy/api/graphql",async route=>{
      if(route.request().postDataJSON().operationName==="LibraryLoginServer"){probes++;await held}
      await route.fallback();
    });
    const panel=page.locator("details:has(> #library-login-summary)");
    const password=panel.getByLabel(copy.loginPassword,{exact:true});
    const username=panel.getByLabel(copy.loginUser,{exact:true});
    const submit=button(page,copy.loginSubmit);
    await username.fill("قارئ");
    await expect(username).toHaveCSS("direction","rtl");
    await expect(password).toHaveAttribute("type","password");
    await password.fill("fixture-password");
    try {
      await submit.press("Enter");
      const pending=button(page,copy.loginPending);
      await expect(pending).toBeFocused();
      await expect(pending).toBeDisabled();
      await expect(username).toHaveJSProperty("readOnly",true);
      await expect(password).toHaveJSProperty("readOnly",true);
      await page.keyboard.press("Enter");
      await expect.poll(()=>probes).toBe(1);
      await expect(password).toHaveValue("");
    } finally { release() }
    const warning=page.getByRole("alert").filter({hasText:copy.loginVersion});
    await expect(warning).toHaveCount(1);
    await expect(warning).toBeInViewport({ratio:1});
    if(language!=="en")await expect(page.getByText(/UI Login needs a supported/)).toHaveCount(0);
    await expect(submit).toBeFocused();
    await expect(username).toBeEditable();
    await expect(password).toBeEditable();
    await expect(submit).toBeEnabled();
    expect(probes).toBe(1);
    expect(state.issued).toBe(0);
    expect(state.wrong).toBe(0);
    expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toMatch(/fixture-password|قارئ/);
    if(["de","ru","ja"].includes(language))await page.screenshot({path:info.outputPath("protected-"+language+".png")});
  });
}

for(const when of ["review","verification","restore","readback","unchanged"]) test("separate only the reviewed library · "+when,async({page,baseURL})=>{
  const server=baseURL+"/primary";
  await setup(page,baseURL!,"/primary");
  await signIn(page);
  await expect(button(page,"Sign out of Suwayomi")).toBeVisible();
  const original="11111111-1111-4111-8111-111111111111";
  const changed="22222222-2222-4222-8222-222222222222";
  const writes:string[]=[];
  let marker=original,held=false;
  let unblock!:()=>void;
  const gate=new Promise<void>(resolve=>{unblock=resolve});
  const saved=()=>page.evaluate(server=>JSON.parse(localStorage.getItem("yomikura-library-sessions-v1")!)[server]?.marker,server);
  await expect.poll(saved).toBe(original);
  await page.route("**/primary/api/graphql",async route=>{
    const {operationName,variables}=route.request().postDataJSON();
    if(operationName==="YomikuraCreateLibraryIdentity"){
      writes.push(variables.value);
      marker=variables.value;
      return route.fulfill({json:{data:{}}});
    }
    if(operationName==="YomikuraLibraryIdentity"){
      if(when==="verification" || (when==="readback" && writes.length)){held=true;await gate}
      return route.fulfill({json:{data:{metas:{nodes:[{key:"yomikura.library.identity.v1",value:marker}]}}}});
    }
    return route.fallback();
  });
  const action=button(page,"Separate this library’s saved data");
  const setOther=()=>page.evaluate(({server,changed})=>{
    const key="yomikura-library-sessions-v1";
    const all=JSON.parse(localStorage.getItem(key)!);
    all[server]={marker:changed};
    localStorage.setItem(key,JSON.stringify(all));
  },{server,changed});
  await action.press("Enter");
  const dialog=page.getByRole("alertdialog",{name:"Keep this library separate?"});
  await expect(dialog).toBeVisible();
  if(when==="review"){marker=changed;await setOther()}
  if(when==="restore")await page.evaluate(({server,original})=>{
    localStorage.setItem("yomikura-library-restores-v1",JSON.stringify({[server]:{
      token:"44444444-4444-4444-8444-444444444444",originalMarker:original,profile:"one",
    }}));
  },{server,original});
  try{
    await dialog.getByRole("button",{name:"Separate saved data",exact:true}).click();
    if(when==="verification" || when==="readback"){await expect.poll(()=>held).toBe(true);await setOther()}
  }finally{unblock()}
  await expect(dialog).toHaveCount(0);
  await expect(action).toBeEnabled();
  if(when==="unchanged"){
    await expect.poll(()=>writes.length).toBe(1);
    await expect.poll(saved).toBe(writes[0]);
    expect(writes[0]).not.toBe(original);
    return;
  }
  await expect(action.locator("..").getByRole("alert")).toBeVisible();
  expect(writes).toHaveLength(when==="readback"?1:0);
  expect(await saved()).toBe(when==="restore"?original:changed);
});


for (const [language,separate,question,compare,alternate,check,different] of [
  ["en", "Separate this library’s saved data", "Keep this library separate?", "Compare another address", "Alternate server address", "Compare library markers", "Different library marker. Keep these libraries separate."],
  ["de", "Lesedaten dieser Bibliothek trennen", "Bibliothek getrennt halten?", "Andere Adresse vergleichen", "Alternative Serveradresse", "Kennungen vergleichen", "Unterschiedliche Kennungen. Halte diese Bibliotheken getrennt."],
  ["es", "Separar datos de esta biblioteca", "¿Mantener esta biblioteca separada?", "Comparar otra dirección", "Dirección alternativa del servidor", "Comparar identificadores", "Identificadores diferentes. Mantén separadas las bibliotecas."],
  ["fr", "Séparer les données de cette bibliothèque", "Garder cette bibliothèque séparée ?", "Comparer une autre adresse", "Autre adresse du serveur", "Comparer les identifiants", "Identifiants différents. Gardez ces bibliothèques séparées."],
  ["it", "Separa i dati della libreria", "Tenere separata la libreria?", "Confronta un altro indirizzo", "Indirizzo alternativo del server", "Confronta identificativi", "Identificativi diversi. Mantieni separate le librerie."],
  ["ja", "このライブラリのデータを分ける", "ライブラリを分けますか？", "別のアドレスと比較", "別のサーバーアドレス", "識別子を比較", "識別子が異なります。別のライブラリとして扱ってください。"],
  ["ko", "이 서재 데이터 분리", "서재를 분리할까요?", "다른 주소 비교", "다른 서버 주소", "식별자 비교", "식별자가 다릅니다. 서재를 분리해 두세요."],
  ["pt", "Separar dados desta biblioteca", "Manter esta biblioteca separada?", "Comparar outro endereço", "Endereço alternativo do servidor", "Comparar identificadores", "Identificadores diferentes. Mantenha as bibliotecas separadas."],
  ["ru", "Отделить данные библиотеки", "Отделить эту библиотеку?", "Сравнить другой адрес", "Другой адрес сервера", "Сравнить идентификаторы", "Идентификаторы разные. Не объединяйте библиотеки."],
  ["zh", "分开保存此书库的数据", "将此书库分开保存？", "比较其他地址", "其他服务器地址", "比较书库标识", "书库标识不同。请保持两个书库独立。"],
]) test("localized identity review cancels and comparison checks only the entered address · "+language,async({page,baseURL},info)=>{
  await page.setViewportSize({width:1024,height:768});
  const loads:string[]=[];
  page.on("request",request=>{
    if(request.resourceType()==="script" && /\/(identity|device)-[a-z]{2}-/.test(request.url()))loads.push(request.url());
  });
  const copy=(await import("../../src/locales/profiles/profiles-"+language)).default;
  const state=await setup(page,baseURL!,"/primary",false,language);
  const login=page.locator("details:has(> #library-login-summary)");
  await login.getByLabel(copy.loginUser,{exact:true}).fill("test-reader");
  await login.getByLabel(copy.loginPassword,{exact:true}).fill("fixture-password");
  await button(page,copy.loginSubmit).press("Enter");
  const writes:string[]=[];
  await page.route("**/primary/api/graphql",async route=>{
    const op=route.request().postDataJSON();
    if(op.operationName==="YomikuraCreateLibraryIdentity")writes.push(op.operationName);
    await route.fallback();
  });
  const action=button(page,separate);
  await expect(action).toBeEnabled();
  await action.press("Enter");
  const review=page.getByRole("alertdialog",{name:question,exact:true});
  await expect(review).toContainText(baseURL+"/primary");
  await expect(review.getByRole("button").first()).toBeFocused();
  if(language!=="en")await expect(review).not.toContainText("Give this library");
  if(["de","ja","ru"].includes(language))await page.screenshot({path:info.outputPath("identity-"+language+".png")});
  await page.keyboard.press("Escape");
  await expect(action).toBeFocused();
  const seen:string[]=[];
  await page.context().addCookies([{name:"fixture",value:"test",url:baseURL!}]);
  await page.route("**/alternate/api/graphql",async route=>{
    const request=route.request();
    expect(await request.headerValue("authorization")).toBeNull();
    expect(await request.headerValue("cookie")).toBeNull();
    seen.push(request.postDataJSON().operationName);
    await route.fulfill({json:{data:{metas:{nodes:[{key:"yomikura.library.identity.v1",value:"22222222-2222-4222-8222-222222222222"}]}}}});
  });
  await page.getByText(compare,{exact:true}).press("Enter");
  const input=page.getByLabel(alternate,{exact:true});
  await input.fill(baseURL+"/alternate/");
  await button(page,check).press("Enter");
  await expect(page.getByText(different,{exact:true})).toBeVisible();
  expect(loads).toHaveLength(language==="en"?0:1);
  if(language!=="en")expect(loads[0]).toContain("/identity-"+language+"-");
  expect(seen).toEqual(["YomikuraLibraryIdentity"]);
  expect(writes).toEqual([]);
  expect(state.wrong).toBe(0);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.serverBaseUrl)).toBe(baseURL+"/primary");
});

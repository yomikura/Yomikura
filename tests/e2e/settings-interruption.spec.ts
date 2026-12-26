import {test,expect} from "@playwright/test";
import {desktopPreview} from "./fixtures/desktopPreview";
for(const desktop of [false,true])for(const reduced of [false,true]){
 test("return destinations under interruption "+JSON.stringify({desktop,reduced}),async({page})=>{
   const errors:string[]=[];
   page.on("pageerror",error=>errors.push(error.message));
   if(desktop) await desktopPreview(page,1440,900,"light");
   else {
     await page.setViewportSize({width:1440,height:900});
     await page.route("**/api/graphql", r=>r.abort());
     await page.addInitScript(()=>localStorage.setItem("yomikura-settings", JSON.stringify({version:0,state:{serverBaseUrl:"http://127.0.0.1:4567",mockMode:true,connectionStatus:"connected",themeMode:"dark"}})));
   }
   await page.emulateMedia({reducedMotion:reduced?"reduce":"no-preference"});
   await page.goto("/library");
   const settings=page.getByRole("link",{name:"Settings",exact:true});
   const modal=page.getByRole("dialog",{name:"Settings",exact:true});
   const search=modal.getByRole("combobox",{name:"Search settings",exact:true});
   await expect(page.locator(".yomi-book").first()).toBeVisible();
   await settings.press("Enter");
   await expect(search).toBeFocused();
   await page.keyboard.press("Escape");
   await expect(settings).toBeFocused();
   await settings.press("Enter");
   await page.setViewportSize({width:1024,height:768});
   await expect(modal).toHaveCount(1);
   await expect(search).toBeFocused();
   await expect(modal).toBeInViewport();
   const combo=modal.getByRole("combobox",{name:"Language",exact:true});
   await combo.press("Enter");
   await expect(page.getByRole("listbox")).toBeVisible();
   // A resize can dismiss the popup itself. Neither the closing option
   // nor a second Back request should consume an extra history entry.
   await page.setViewportSize({width:1280,height:800});
   await page.keyboard.press("Escape");
   await page.keyboard.press("Escape");
   await expect(modal).toHaveCount(0);
   await expect(settings).toBeFocused();
   await page.goForward();
   await expect(search).toBeFocused();
   await page.mouse.click(3,3);
   await expect(modal).toHaveCount(0);
   await expect(settings).toBeFocused();
   await page.goForward();
   await expect(modal).toBeVisible();
   await page.goBack();
   await expect(page).toHaveURL(/\/library$/);
   await expect(settings).toBeFocused();
   for(const route of ["Updates","History","Library"]){
     const link=page.getByRole("navigation",{name:"Primary navigation"}).getByRole("link",{name:route,exact:true});
     await link.press("Enter");
   }
   await expect(page.getByRole("heading",{name:"Library",exact:true})).toBeVisible();
   expect(await page.evaluate(()=>document.querySelectorAll("[aria-modal=true]").length)).toBe(0);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
   expect(errors).toEqual([]);

 });
}
for (const desktop of [false, true]) for (const damage of ["broken", "missing profile", "denied"]) {
  test("settings recovery before connecting · "+damage+" · Desktop "+desktop, async ({page},info) => {
    if (desktop) await desktopPreview(page,1024,768,"light");
    const requests: string[] = [];
    const errors: string[] = [];
    page.on("pageerror",error => errors.push(error.message));
    await page.route("**/api/graphql",route => {
      requests.push(route.request().url());
      return route.abort();
    });
    await page.addInitScript(damage => {
      const key="yomikura-settings";
      if (sessionStorage.getItem("readAgain")) return;
      localStorage.setItem("retained-fixture","intact");
      const raw=damage==="broken"?"{":JSON.stringify({
        state:damage==="denied"?{mockMode:true,language:"en"}:{profiles:[null]},version:0
      });
      localStorage.setItem(key,raw);
      const read=Storage.prototype.getItem;
      (window as any).preserved=()=>read.call(localStorage,key)===raw;
      if (damage==="denied") Storage.prototype.getItem=function(name) {
        if(name===key)throw new DOMException("Denied","SecurityError");
        return read.call(this,name);
      };
    },damage);
    await page.goto("/library");
    if (damage==="denied") {
      await expect(page.getByRole("alert")).toContainText("Couldn’t read settings");
      await expect(page.locator(".yomi-app-shell")).toHaveCount(0);
      await page.screenshot({path:info.outputPath("denied.png")});
    } else {
      await expect(page.getByRole("button",{name:"Skip to library setup"})).toBeVisible();
    }
    expect(await page.evaluate(()=>(window as any).preserved())).toBe(true);
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
    if (damage==="denied") {
      await page.evaluate(()=>sessionStorage.setItem("readAgain","1"));
      await page.getByRole("button",{name:"Reload page"}).press("Enter");
      await expect(page.locator(".yomi-book").first()).toBeVisible();
      expect(await page.evaluate(()=>localStorage.getItem("retained-fixture"))).toBe("intact");
    }
  });
}


for (const desktop of [false,true]) for(const damage of ["unknown settings version","missing endpoint","null endpoint"]) test(damage+" blocks startup without contacting any library · desktop="+desktop,async({page})=>{
  if(desktop)await desktopPreview(page,1024,768,"light");
  const network:string[]=[];
  await page.route("**/api/graphql",route=>{network.push(route.request().url());return route.abort()});
  await page.addInitScript(damage=>{
    const key="yomikura-settings";
    const future=JSON.stringify(damage==="unknown settings version"
      ? {version:1,state:{serverBaseUrl:"https://future.example",extra:"keep"}}
      : {version:0,state:{activeProfileId:"remote",profiles:[{id:"remote",url:"https://remote.example"}],
          serverBaseUrl:damage==="null endpoint"?null:undefined}});
    localStorage.setItem(key,future);
    const calls:string[]=[];
    (window as any).checkVersion=()=>({unchanged:localStorage.getItem(key)===future,calls});
    const host=(window as any).__TAURI_INTERNALS__;
    if(!host)return;
    const original=host.invoke;
    host.invoke=async(cmd:string,args:any)=>{
      if(cmd.startsWith("plugin:fs|")){
        calls.push(cmd);
        if(cmd==="plugin:fs|exists")return true;
        if(cmd==="plugin:fs|read_text_file")return Array.from(new TextEncoder().encode(JSON.stringify({
          version:0,state:{serverBaseUrl:"https://old.example"},
        })));
        return null;
      }
      return original(cmd,args);
    };
  },damage);
  await page.goto("/library");
  await expect(page.getByRole("alert")).toContainText(damage==="unknown settings version"?"version that saved them":"no library address");
  await expect(page.locator(".yomi-app-shell")).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Reload page"})).toBeEnabled();
  expect(await page.evaluate(()=>(window as any).checkVersion())).toEqual({unchanged:true,calls:[]});
  expect(network).toEqual([]);
});


for(const [language,version,endpoint,reload] of [
  ["de", "Diese Version kann deine Einstellungen nicht lesen. Öffne die Version, die sie gespeichert hat.", "Die Bibliotheksadresse fehlt. Stelle vor dem Neuladen eine vollständige Einstellungskopie wieder her.", "Seite neu laden"],
  ["es", "Esta versión no puede leer tus ajustes. Abre la versión que los guardó.", "Falta la dirección de la biblioteca. Restaura una copia completa de los ajustes antes de recargar.", "Recargar página"],
  ["fr", "Cette version ne peut pas lire vos réglages. Ouvrez la version qui les a enregistrés.", "L’adresse de la bibliothèque manque. Restaurez une copie complète des réglages avant de recharger.", "Recharger la page"],
  ["it", "Questa versione non può leggere le impostazioni. Apri la versione che le ha salvate.", "Manca l’indirizzo della libreria. Ripristina una copia completa delle impostazioni prima di ricaricare.", "Ricarica la pagina"],
  ["ja", "このバージョンでは設定を読み込めません。設定を保存したバージョンで開いてください。", "ライブラリのアドレスがありません。設定の完全なコピーを復元してから再読み込みしてください。", "再読み込み"],
  ["ko", "이 버전은 설정을 읽을 수 없습니다. 설정을 저장한 버전으로 여세요.", "서재 주소가 없습니다. 전체 설정 사본을 복원한 뒤 다시 로드하세요.", "다시 불러오기"],
  ["pt", "Esta versão não consegue ler as configurações. Abra a versão que as salvou.", "Falta o endereço da biblioteca. Restaure uma cópia completa das configurações antes de recarregar.", "Recarregar página"],
  ["ru", "Эта версия не может прочитать настройки. Откройте версию, в которой они сохранены.", "Нет адреса библиотеки. Восстановите полную копию настроек и перезагрузите приложение.", "Обновить"],
  ["zh", "此版本无法读取设置。请使用保存设置时的版本打开。", "缺少书库地址。请先恢复完整的设置副本，再重新加载。", "重新加载"],
]) test("display language survives a blocked startup without loading the profile · "+language,async({page},info)=>{
  const calls:string[]=[];
  await page.route("**/api/graphql",route=>{calls.push(route.request().url());return route.abort()});
  await page.addInitScript(language=>{
    const state={language,activeProfileId:"remote",profiles:[{id:"remote",url:"https://example.invalid"}]};
    const snapshot=JSON.stringify({version:sessionStorage.getItem("missing")?0:1,state});
    localStorage.setItem("yomikura-settings",snapshot);
    (window as any).preserved=()=>localStorage.getItem("yomikura-settings")===snapshot;
  },language);
  await page.goto("/library");
  await expect(page.getByRole("alert")).toHaveText(version);
  await expect(page.getByRole("main")).toHaveAttribute("lang",language);
  expect(await page.evaluate(()=>(window as any).preserved())).toBe(true);
  await page.evaluate(()=>sessionStorage.setItem("missing","1"));
  await page.getByRole("button",{name:reload,exact:true}).press("Enter");
  await expect(page.getByRole("alert")).toHaveText(endpoint);
  expect(await page.evaluate(()=>(window as any).preserved())).toBe(true);
  expect(calls).toEqual([]);
  if(["de","ja","ru"].includes(language))await page.screenshot({path:info.outputPath("recovery-"+language+".png")});
});

test("display language survives as English fallback when both dictionaries are missing",async({page})=>{
  await page.route(/\/reading-(de|en)-[^/]+\.js$/,route=>route.abort());
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:1,state:{language:"de"}})));
  await page.goto("/library");
  await expect(page.getByRole("alert")).toContainText("version that saved them");
  await expect(page.getByRole("main")).toHaveAttribute("lang","en");
  await expect(page.getByRole("button",{name:"Reload page"})).toBeVisible();
});

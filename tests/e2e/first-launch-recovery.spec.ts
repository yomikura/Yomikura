import {expect,test} from "@playwright/test";
import {desktopPreview} from "./fixtures/desktopPreview";

for(const [language,skip,start,help,retry,download] of [
  ["en","Skip to library setup","Set up my library","Help with setup","Try again","Download Java manually"],
  ["es","Ir a la configuración","Configurar mi biblioteca","Ayuda de configuración","Reintentar","Descargar Java manualmente"],
  ["fr","Configurer directement","Configurer ma bibliothèque","Aide à la configuration","Réessayer","Télécharger Java manuellement"],
  ["de","Direkt zur Einrichtung","Bibliothek einrichten","Hilfe zur Einrichtung","Erneut versuchen","Java manuell herunterladen"],
  ["ja","設定に進む","ライブラリを設定","設定のヘルプ","再試行","Java を手動でダウンロード"],
  ["pt","Ir para configuração","Configurar biblioteca","Ajuda de configuração","Tentar novamente","Baixar Java manualmente"],
  ["zh","跳至书库设置","设置我的书库","设置帮助","重试","手动下载 Java"],
  ["ru","К настройке библиотеки","Настроить библиотеку","Помощь с настройкой","Повторить","Скачать Java вручную"],
  ["it","Vai alla configurazione","Configura libreria","Aiuto per la configurazione","Riprova","Scarica Java manualmente"],
  ["ko","서재 설정으로 건너뛰기","내 서재 설정","설정 도움말","다시 시도","Java 직접 다운로드"],
]){
  test("first library setup explains an interrupted download · "+language,async({page},info)=>{
    await desktopPreview(page,1024,768,"light",language,true);
    await page.goto("/library");
    await page.getByRole("button",{name:skip}).click();
    const choices=page.locator(".room-row");
    await expect(choices).toHaveCount(2);
    await expect(choices.first()).toHaveAttribute("aria-pressed","true");
    await expect(choices.first()).not.toContainText(/Java|Suwayomi|server/i);
    await expect(choices.last()).toContainText("Suwayomi");
    expect(await page.locator(".room-options,.room-row,.room-folder").evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth+1))).toBe(true);
    await page.screenshot({path:info.outputPath(language+"-choose.png")});
    await page.getByRole("button",{name:start,exact:true}).click();
    const problem=page.locator(".yomi-setup-intro");
    await expect(problem).toContainText(/internet|connexion|接続|conexão|网络|интернет|connessione|인터넷/i);
    await expect(problem).not.toContainText(/Java|JRE|Suwayomi|safe|change folders|port 4567|welcome_/);
    const details=page.locator("details").filter({hasText:help});
    await expect(details.locator("pre")).toBeHidden();
    await page.screenshot({path:info.outputPath(language+"-recovery.png")});
    await details.locator("summary").press("Enter");
    await expect(details.locator("pre")).toContainText("Java download failed");
    const manual=details.getByRole("link",{name:download,exact:true});
    await expect(manual).toHaveAttribute("href","https://adoptium.net/temurin/releases/?version=21&package=jre");
    await details.getByRole("button").click();
    await expect(details.getByRole("alert")).toBeVisible();
    await page.getByRole("button",{name:retry,exact:true}).click();
    await expect(problem).toContainText(/folder permissions|permisos|droits|Berechtigungen|アクセス権|permissões|权限|права|permessi|권한/i);
    expect(await page.evaluate(()=> (window as any).setupAttempts)).toEqual(["C:/Example/server-data","C:/Example/server-data"]);
    await expect(details.getByRole("alert")).toHaveCount(0);
    await expect(page.locator(".yomi-setup-panel")).toBeVisible();
    expect(await page.locator(".yomi-setup-panel").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  });
}

for(const [language,skip,action] of [["de","Direkt zur Einrichtung","Diese HTTPS-Adresse verwenden und anmelden"],["ja","設定に進む","この HTTPS アドレスでログイン"],["ru","К настройке библиотеки","Войти по этому адресу HTTPS"]]){
  test("an unreachable protected address offers a localized choice without switching · "+language,async({page})=>{
    await desktopPreview(page,1024,768,"light",language,true);
    await page.goto("/library");
    await page.getByRole("button",{name:skip}).click();
    await page.locator(".room-row").last().click();
    const form=page.locator("#welcome-connect-form");
    const current=()=>page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.serverBaseUrl);
    const original=await current();
    await form.locator("input").fill("https://library.example.invalid");
    await form.locator("button").press("Enter");
    await expect(page.getByRole("button",{name:action})).toBeVisible();
    expect(await current()).toBe(original);
    await form.locator("input").fill("http://library.example.invalid");
    await expect(page.getByRole("button",{name:action})).toHaveCount(0);
    expect(await current()).toBe(original);
  });
}

for (const reduced of [false, true]) {
  test("setup keeps instructions opaque from the first frame · reduced motion "+reduced, async ({page})=>{
    await page.emulateMedia({reducedMotion:reduced?"reduce":"no-preference"});
    await page.setViewportSize({width:1024,height:768});
    await page.route("**/api/graphql",route=>route.abort());
    // Freeze only the real entrance at its starting keyframe. A fast
    // connection result may already be visible while this is animating.
    await page.addInitScript(()=>{
      document.addEventListener("animationstart",event=>{
        if(event.animationName!=="room-enter")return;
        const node=event.target as Element;
        for(const effect of node.getAnimations()){
          effect.pause();
          effect.currentTime=0;
        }
      },true);
    });
    await page.goto("/library");
    await page.getByRole("button",{name:"Skip to library setup"}).click();
    const form=page.locator("#welcome-connect-form");
    await form.locator("input").fill("https://library.example.invalid");
    await form.locator("input").press("Enter");
    await expect(form.getByRole("alert")).toBeVisible();
    const step=page.locator(".yomi-setup-panel section").filter({has:form});
    await expect(step).toHaveCSS("animation-name",reduced?"none":"room-enter");
    await expect(step).toHaveCSS("opacity","1");
  });
}


for(const [language,skip,custom,portable,choose] of [
  ["en", "Skip to library setup", "Custom folder", "Portable mode", "Choose a folder"],
  ["de", "Direkt zur Einrichtung", "Eigener Ordner", "Portabler Modus", "Ordner auswählen"],
  ["es", "Ir a la configuración", "Carpeta personalizada", "Modo portátil", "Elegir carpeta"],
  ["fr", "Configurer directement", "Dossier personnalisé", "Mode portable", "Choisir un dossier"],
  ["it", "Vai alla configurazione", "Cartella personalizzata", "Modalità portatile", "Scegli cartella"],
  ["ja", "設定に進む", "指定フォルダー", "ポータブルモード", "フォルダーを選択"],
  ["ko", "서재 설정으로 건너뛰기", "사용자 지정 폴더", "휴대용 모드", "폴더 선택"],
  ["pt", "Ir para configuração", "Pasta personalizada", "Modo portátil", "Escolher pasta"],
  ["ru", "К настройке библиотеки", "Своя папка", "Портативный режим", "Выбрать папку"],
  ["zh", "跳至书库设置", "自定义文件夹", "便携模式", "选择文件夹"],
]) test("folder review returns focus after a cancelled custom choice · "+language,async({page},info)=>{
  await desktopPreview(page,1024,768,"light",language,true);
  await page.goto("/library");
  await page.getByRole("button",{name:skip,exact:true}).click();
  const options=page.locator(".room-folder-options");
  const opener=page.locator(".room-folder button[aria-expanded]");
  await opener.press("Enter");
  if(language!=="en")await expect(options).not.toContainText(/Choose an empty folder|Choose a folder|Portable mode|setup_/);
  await options.getByRole("button",{name:portable,exact:true}).press("Enter");
  await expect(opener).toBeFocused();
  await expect(opener).toContainText(portable);
  await page.evaluate(()=>{
    const ipc=(window as any).__TAURI_INTERNALS__;
    const invoke=ipc.invoke;
    let calls=0;
    ipc.invoke=async(cmd:string,args:unknown)=>{
      if(cmd!=="choose_library_location")return invoke(cmd,args);
      if(++calls===1)return new Promise(resolve=>{(window as any).cancelPicker=()=>resolve(null)});
      return {path:"D:/Books/مكتبة",availableBytes:1610612736};
    };
  });
  await opener.press("Enter");
  const pick=options.getByRole("button",{name:choose,exact:true});
  await pick.press("Enter");
  await expect(pick).toBeDisabled();
  await page.evaluate(()=>(window as any).cancelPicker());
  await expect(pick).toBeFocused();
  await expect(opener).toContainText(portable);
  await pick.press("Enter");
  await expect(opener).toContainText(custom);
  await expect(opener).toContainText("D:/Books/مكتبة");
  await expect(opener).toContainText((1.5).toLocaleString(language)+" GiB");
  await expect(opener).toBeFocused();
  await expect(options).toHaveCount(0);
  expect(await page.evaluate(()=>(window as any).setupAttempts)).toBeUndefined();
  if(["de","ja","ru"].includes(language))await page.screenshot({path:info.outputPath("folder-"+language+".png")});
});


for(const [language,use,question,latest,timeout,unreadable] of [
  ["en", "Use portable folder", "Use this portable library folder?", "Latest attempt", "Suwayomi didn’t open its port within 75 seconds", "Startup diagnostics could not be read."],
  ["de", "Portablen Ordner verwenden", "Diesen portablen Ordner verwenden?", "Letzter Versuch", "Suwayomi hat den Port nicht innerhalb von 75 Sekunden geöffnet", "Startdiagnose konnte nicht gelesen werden."],
  ["es", "Usar carpeta portátil", "¿Usar esta carpeta portátil?", "Último intento", "Suwayomi no abrió el puerto en 75 segundos", "No se pudo leer el diagnóstico de inicio."],
  ["fr", "Utiliser le dossier portable", "Utiliser ce dossier portable ?", "Dernière tentative", "Suwayomi n’a pas ouvert son port dans les 75 secondes", "Impossible de lire le diagnostic."],
  ["it", "Usa cartella portatile", "Usare questa cartella portatile?", "Ultimo tentativo", "Suwayomi non ha aperto la porta entro 75 secondi", "Impossibile leggere la diagnostica."],
  ["ja", "ポータブルフォルダーを使う", "このポータブルフォルダーを使いますか？", "直近の起動", "75 秒以内に Suwayomi のポートが開きませんでした", "起動診断を読み込めませんでした。"],
  ["ko", "휴대용 폴더 사용", "이 휴대용 폴더를 사용할까요?", "최근 시도", "Suwayomi가 75초 안에 포트를 열지 못했습니다", "시작 진단을 읽을 수 없습니다."],
  ["pt", "Usar pasta portátil", "Usar esta pasta portátil?", "Última tentativa", "O Suwayomi não abriu a porta em 75 segundos", "Não foi possível ler o diagnóstico."],
  ["ru", "Использовать портативную папку", "Использовать эту портативную папку?", "Последняя попытка", "Suwayomi не открыл порт за 75 секунд", "Не удалось прочитать данные запуска."],
  ["zh", "使用便携文件夹", "使用此便携文件夹？", "最近一次尝试", "Suwayomi 未在 75 秒内打开端口", "无法读取启动诊断。"],
]) test("desktop diagnostics and portable folder review stay local · "+language,async({page},info)=>{
  await desktopPreview(page,1024,768,"dark",language);
  const requests:string[]=[];
  page.on("request",request=>{
    if(request.resourceType()==="script" && /\/(device|identity)-[a-z]{2}-/.test(request.url())) requests.push(request.url());
  });
  await page.goto("/library");
  await expect(page.locator("#main-content")).toBeVisible();
  expect(requests).toEqual([]);
  await page.addInitScript(({language})=>{
    const serverBaseUrl="http://127.0.0.1:4567";
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      language,serverBaseUrl,activeProfileId:"default",managedLibraryProfileId:"default",
      profiles:[{name:"Local",id:"default",url:serverBaseUrl}],serverDataPath:"C:/Example/Original",
      mockMode:false,connectionStatus:"connected",portableMode:false,
    }}));
  },{language});
  await page.goto("/settings/advanced");
  await page.evaluate(()=>{
    const host=(window as any).__TAURI_INTERNALS__;
    const invoke=host.invoke;
    const calls:string[]=(window as any).deviceChecks=[];
    host.invoke=async(cmd:string,args:any)=>{
      calls.push(cmd);
      if(cmd==="get_backend_startup_attempts"){
        if(calls.filter(n=>n===cmd).length>1)throw Error("Unavailable");
        return [{id:"sample",startedAt:1700000000000,elapsedMs:75600,port:4567,java:[21,0,7,0],runtime:"Suwayomi",exitCode:1,outcome:"portTimeout"}];
      }
      if(cmd==="get_portable_data_path")return "D:/Example/portable";
      if(cmd==="validate_library_folder")return;
      return invoke(cmd,args);
    };
  });
  const tools=page.locator('section[aria-labelledby="portable-storage-title"]');
  const select=tools.getByRole("button",{name:use,exact:true});
  await select.press("Enter");
  const modal=page.getByRole("alertdialog",{name:question,exact:true});
  await expect(modal).toContainText("D:/Example/portable");
  await expect(modal.getByRole("button").first()).toBeFocused();
  if(["ru","ja","de"].includes(language))await page.screenshot({path:info.outputPath("portable-"+language+".png")});
  await page.keyboard.press("Escape");
  await expect(select).toBeFocused();
  const diagnostics=page.getByRole("dialog").locator("details.yomi-error-details");
  await expect(diagnostics).toHaveCount(1);
  await diagnostics.locator("summary").focus();
  await expect(diagnostics.locator("summary")).toBeFocused();
  await diagnostics.locator("summary").press("Enter");
  await expect(diagnostics).toContainText(latest);
  await expect(diagnostics).toContainText(timeout);
  await expect(diagnostics).toContainText((75.6).toLocaleString(language));
  await expect(diagnostics).toContainText("4567");
  await diagnostics.locator("summary").press("Enter");
  await expect(diagnostics).not.toHaveAttribute("open","");
  await diagnostics.locator("summary").press("Enter");
  await expect(diagnostics).toContainText(unreadable);
  await expect(diagnostics).not.toContainText(timeout);
  expect(requests).toHaveLength(language==="en"?0:1);
  if(language!=="en")expect(requests[0]).toContain("/device-"+language+"-");
  expect(await page.evaluate(()=>(window as any).deviceChecks.filter((cmd:string)=>["stop_backend","validate_library_folder"].includes(cmd)))).toEqual(["validate_library_folder"]);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem("yomikura-settings")!).state.serverDataPath)).toBe("C:/Example/Original");
});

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

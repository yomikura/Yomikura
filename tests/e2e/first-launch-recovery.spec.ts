import {expect,test} from "@playwright/test";
import {desktopPreview} from "./fixtures/desktopPreview";

for(const [language,skip,start,help,retry] of [
  ["en","Skip to library setup","Set up my library","Help with setup","Try again"],
  ["es","Ir a la configuración","Configurar mi biblioteca","Ayuda de configuración","Reintentar"],
  ["fr","Configurer directement","Configurer ma bibliothèque","Aide à la configuration","Réessayer"],
  ["de","Direkt zur Einrichtung","Bibliothek einrichten","Hilfe zur Einrichtung","Erneut versuchen"],
  ["ja","設定に進む","ライブラリを設定","設定のヘルプ","再試行"],
  ["pt","Ir para configuração","Configurar biblioteca","Ajuda de configuração","Tentar novamente"],
  ["zh","跳至书库设置","设置我的书库","设置帮助","重试"],
  ["ru","К настройке библиотеки","Настроить библиотеку","Помощь с настройкой","Повторить"],
  ["it","Vai alla configurazione","Configura libreria","Aiuto per la configurazione","Riprova"],
  ["ko","서재 설정으로 건너뛰기","내 서재 설정","설정 도움말","다시 시도"],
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

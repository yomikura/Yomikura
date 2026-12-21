import {expect,test} from "@playwright/test";
import {desktopPreview} from "./fixtures/desktopPreview";

const languages={
  "en": [
    "System notifications",
    "Send test",
    "Enable notifications",
    "Hide activity details",
    "Quiet hours end",
    "Notifications are ready. Open notification settings.",
    "Open Yomikura"
  ],
  "de": [
    "Systembenachrichtigungen",
    "Test senden",
    "Benachrichtigungen aktivieren",
    "Aktivitätsdetails ausblenden",
    "Ende der Ruhezeit",
    "Benachrichtigungen sind bereit. Einstellungen öffnen.",
    "Yomikura öffnen"
  ],
  "es": [
    "Notificaciones del sistema",
    "Enviar prueba",
    "Activar notificaciones",
    "Ocultar detalles de actividad",
    "Fin del silencio",
    "Las notificaciones están listas. Abre los ajustes.",
    "Abrir Yomikura"
  ],
  "fr": [
    "Notifications système",
    "Envoyer un test",
    "Activer les notifications",
    "Masquer les détails de l’activité",
    "Fin du silence",
    "Les notifications sont prêtes. Ouvrez les paramètres.",
    "Ouvrir Yomikura"
  ],
  "it": [
    "Notifiche di sistema",
    "Invia prova",
    "Attiva notifiche",
    "Nascondi dettagli attività",
    "Fine silenzio",
    "Le notifiche sono pronte. Apri le impostazioni.",
    "Apri Yomikura"
  ],
  "pt": [
    "Notificações do sistema",
    "Enviar teste",
    "Ativar notificações",
    "Ocultar detalhes da atividade",
    "Fim do silêncio",
    "As notificações estão prontas. Abra as configurações.",
    "Abrir Yomikura"
  ],
  "ru": [
    "Системные уведомления",
    "Отправить тест",
    "Включить уведомления",
    "Скрывать подробности",
    "Конец тишины",
    "Уведомления готовы. Откройте настройки.",
    "Открыть Yomikura"
  ],
  "ja": [
    "システム通知",
    "テスト送信",
    "通知を有効にする",
    "活動の詳細を隠す",
    "終了時刻",
    "通知を利用できます。通知設定を開きます。",
    "Yomikura を開く"
  ],
  "ko": [
    "시스템 알림",
    "테스트 보내기",
    "알림 켜기",
    "활동 세부 정보 숨기기",
    "종료 시간",
    "알림이 준비되었습니다. 알림 설정을 여세요.",
    "Yomikura 열기"
  ],
  "zh": [
    "系统通知",
    "发送测试",
    "开启通知",
    "隐藏活动详情",
    "结束时间",
    "通知已就绪。打开通知设置。",
    "打开 Yomikura"
  ]
};
for(const [language,[title,send,enable,privacy,start,testText,action]] of Object.entries(languages)){
  test("localized notification controls and browser payload · "+language,async({page,context,baseURL},info)=>{
    await page.setViewportSize({width:1024,height:768});
    await context.grantPermissions(["notifications"],{origin:baseURL});
    await page.addInitScript(language=>{
      localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
        mockMode:true,language,serverBaseUrl:"http://127.0.0.1:4567",activeProfileId:"default",
        themeMode:"light",colorPalette:"forest",experience:{chapterNotices:{quietFrom:"",quietUntil:""}},
      }}));
    },language);
    await page.goto("/settings/library#system-notifications");
    await page.evaluate(async()=>{await navigator.serviceWorker.ready});
    const panel=page.getByRole("region",{name:title,exact:true});
    await panel.getByRole("button",{name:enable,exact:true}).click();
    const quiet=panel.getByLabel(start,{exact:true});
    await expect(quiet).toBeVisible();
    await expect(panel.getByRole("checkbox",{name:privacy,exact:true})).toBeChecked();
    await panel.getByRole("button",{name:send,exact:true}).press("Enter");
    // Observe the app's acknowledgement before querying the OS-backed list.
    // Distinguish a delivery failure from an alert lost after acknowledgement.
    await expect.poll(()=>page.evaluate(()=>localStorage.getItem("yomikura-alert-stamp:test"))).not.toBeNull();
    await expect.poll(()=>page.evaluate(async()=>{
      const registration=await navigator.serviceWorker.ready;
      const [n]=await registration.getNotifications({tag:"yomikura.test"});
      if(!n)return null;
      return [n.body,(n as any).actions[0]?.title??null];
    }),{timeout:12000}).toEqual([testText,action]);
    expect(await panel.evaluate(node=>[node,...node.querySelectorAll("label,button,.notice-access")].every(el=>el.scrollWidth<=el.clientWidth+1))).toBe(true);
    if(["de","ru","ja"].includes(language)){
      await panel.evaluate(node=>node.scrollIntoView({block:"start"}));
      await page.screenshot({path:info.outputPath("alerts-"+language+".png"),animations:"disabled"});
    }
  });
}

test("Desktop passes a locale code and fixed kind without accepting free-form notification text",async({page})=>{
  await desktopPreview(page,1280,800,"dark");
  await page.addInitScript(()=>{
    const key="yomikura-settings";
    const prefs=JSON.parse(localStorage.getItem(key)!);
    prefs.state.language="de";
    localStorage.setItem(key,JSON.stringify(prefs));
    const host=(window as any).__TAURI_INTERNALS__;
    const invoke=host.invoke;
    host.invoke=async(cmd:string,args:unknown)=>{
      if(cmd==="show_system_notification"){(window as any).sent=args;return}
      return invoke(cmd,args);
    };
  });
  await page.goto("/settings/library#system-notifications");
  await page.getByRole("button",{name:languages.de[2],exact:true}).click();
  await page.getByRole("button",{name:languages.de[1],exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).sent)).toEqual({
    kind:"test",extra:{language:"de"},server:false,percent:null,discreet:true,background:false,
  });
  const trigger=()=>page.evaluate(()=>(window as any).simulateNotice("updates"));
  await expect.poll(trigger).toBe(true);
  const confirm=page.getByRole("alertdialog",{name:"Diese Benachrichtigung öffnen?"});
  await expect(confirm.getByRole("button",{name:"Hier bleiben"})).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(confirm).toHaveCount(0);
  await expect(page).toHaveURL(/settings\/library#system-notifications$/);
  await expect.poll(trigger).toBe(true);
  await confirm.getByRole("button",{name:"Öffnen",exact:true}).press("Enter");
  await expect(page).toHaveURL(/\/updates$/);
});

test("translated reader directory follows heading changes and returns focus to the chosen section",async({page})=>{
  await page.setViewportSize({width:1024,height:768});
  await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
    mockMode:true,language:"de",serverBaseUrl:"http://127.0.0.1:4567",activeProfileId:"default",
  }})));
  await page.goto("/settings/reader");
  const jump=page.getByRole("combobox",{name:"Zu den Lesereinstellungen"});
  const title=page.locator("#reader-presets-title");
  await expect(title).toHaveText("Layoutvorlagen");
  await jump.press("Enter");
  await expect(page.getByRole("option",{name:"Tastenkürzel",exact:true})).toBeVisible();
  await expect(page.getByRole("option",{name:"Layoutvorlagen",exact:true})).toBeVisible();
  await page.keyboard.press("Escape");
  // Preserve the element and its text node, as React does after a delayed translation.
  await title.evaluate(h=>{h.lastChild!.textContent="Gespeicherte Vorlagen"});
  await jump.press("Enter");
  const option=page.getByRole("option",{name:"Gespeicherte Vorlagen",exact:true});
  await expect(option).toBeVisible();
  await option.click();
  await expect(title).toBeFocused();
});

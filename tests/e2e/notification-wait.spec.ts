import {expect,test} from "@playwright/test";

for(const reduced of [false,true])test("pending notification feedback and late dismissal · reduced motion "+reduced,async({page,context,baseURL},info)=>{
  await context.grantPermissions(["notifications"],{origin:baseURL});
  await page.setViewportSize({width:1024,height:768});
  await page.emulateMedia({reducedMotion:reduced?"reduce":"no-preference"});
  await page.addInitScript(()=>{
    localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{
      mockMode:true,language:"de",serverBaseUrl:"http://127.0.0.1:4567",activeProfileId:"default",
      themeMode:"dark",colorPalette:"ember",experience:{chapterNotices:{quietFrom:"",quietUntil:""}},
    }}));
    Notification.requestPermission=()=>new Promise(resolve=>{
      window.addEventListener("allow-alerts",()=>resolve("granted"),{once:true});
    });
    ServiceWorkerRegistration.prototype.showNotification=async()=>{
      document.documentElement.dataset.sent="yes";
      await new Promise(resolve=>window.addEventListener("complete-test",resolve,{once:true}));
    };
  });
  await page.goto("/settings/library#system-notifications");
  await page.evaluate(async()=>{await navigator.serviceWorker.ready});
  await expect(page.getByRole("combobox",{name:"Einstellungen durchsuchen"})).toHaveAttribute("placeholder","Suchen…");
  const panel=page.getByRole("region",{name:"Systembenachrichtigungen",exact:true});
  const enable=panel.getByRole("button",{name:"Benachrichtigungen aktivieren"});
  await enable.click();
  await expect(enable).toBeDisabled();
  await expect(panel.getByRole("status")).toHaveText("Warte auf Erlaubnis…");
  await page.evaluate(()=>window.dispatchEvent(new Event("allow-alerts")));
  const send=panel.getByRole("button",{name:"Test senden"});
  await send.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-sent","yes");
  await expect(send).toBeDisabled();
  await expect(panel.getByRole("status")).toHaveText("Test wird gesendet…");
  const icon=panel.locator("[data-ringing]");
  await expect(icon).toHaveCSS("animation-name",reduced?"none":"notice-ring");
  if(!reduced)await page.screenshot({path:info.outputPath("sending-de.png")});
  await panel.getByRole("button",{name:"Ausschalten"}).click();
  await expect(enable).toBeEnabled();
  await expect(panel.getByRole("status")).toHaveText("Auf diesem Gerät aus");
  await page.evaluate(()=>window.dispatchEvent(new Event("complete-test")));
  await page.evaluate(()=>navigator.locks.request("yomikura-system-alerts",()=>undefined));
  await expect(icon).toHaveCount(0);
  await expect(panel.getByRole("status")).toHaveCount(1);
  await expect(panel.getByRole("status")).toHaveText("Auf diesem Gerät aus");
});

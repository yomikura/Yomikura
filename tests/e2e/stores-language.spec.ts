import { expect, test } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { translations } from "../../src/locales/translations";
import type english from "../../src/locales/stores/stores-en";

const server = "http://127.0.0.1:45673";
const marker = "33333333-3333-4333-8333-333333333333";
const address = "https://fixture.example/store.json";

for (const language of Object.keys(translations)) {
  test("store trust and removal both require confirmation · " + language, async ({page}, info) => {
    const copy: typeof english = (await import("../../src/locales/stores/stores-"+language)).default;
    await page.setViewportSize({width:1024,height:768});
    await page.addInitScript(({server,marker,language})=>{
      // Isolate this interaction from the normal twelve-hour catalogue check.
      const owner = JSON.stringify([JSON.stringify(["live", server]), marker]);
      localStorage.setItem("yomikura-extension-checks-v1", JSON.stringify({ [owner]:Date.now() }));
      localStorage.setItem("yomikura-library-sessions-v1", JSON.stringify({ [server]: {marker} }));
      localStorage.setItem("yomikura-settings", JSON.stringify({version:0,state:{
        serverBaseUrl:server,activeProfileId:"one",mockMode:false,connectionStatus:"connected",language,
        themeMode:"light",colorPalette:"forest",profiles:[{id:"one",name:"Fixture",url:server}],
      }}));
    },{server,marker,language});
    const writes:string[]=[];
    await page.route("**/api/graphql", async route => {
      const {operationName,query,variables}=route.request().postDataJSON();
      if (/^\s*mutation/.test(query)) writes.push(operationName);
      const store={indexUrl:address,name:"Fixture",isLegacy:false,signingKey:"fixture-signing-identity-123456",badgeLabel:"",contactWebsite:"",contactDiscord:""};
      const fn=(mockSdk as any)[operationName];
      const data=operationName==="GetExtensionStores" ? {extensionStores:{totalCount:1,nodes:[store]}}
        : operationName==="YomikuraLibraryIdentity" ? {metas:{nodes:[{key:"yomikura.library.identity.v1",value:marker}]}}
        : fn ? await fn(variables??{}) : {__typename:"Query"};
      await route.fulfill({json:{data}});
    });
    await page.goto("/extensions/repos");
    const input=page.getByLabel(copy.address,{exact:true});
    const remove=page.getByRole("button",{name:copy.removeNamed.replace("{name}","Fixture"),exact:true});
    await expect(remove).toBeVisible();
    await expect(input).toHaveAccessibleDescription(copy.addressHint);
    const add=page.getByRole("button",{name:copy.add,exact:true});
    await input.fill("http://fixture.example/store.json");
    await add.click();
    await expect(page.getByRole("alert").filter({hasText:copy.https})).toBeVisible();
    await input.fill(address);
    await add.click();
    await expect(page.getByRole("status").filter({hasText:copy.duplicate})).toBeVisible();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    const other="https://new.example/repo.json";
    await input.fill(other);
    await add.press("Enter");
    const dialog=page.getByRole("alertdialog");
    await expect(dialog).toContainText("new.example");
    await expect(dialog.getByRole("button").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(add).toBeFocused();
    await expect(input).toHaveValue(other);
    await remove.press("Enter");
    await expect(dialog).toContainText(copy.removeHint);
    await expect(dialog.getByRole("button").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(remove).toBeFocused();
    await expect(input).toHaveValue(other);
    await expect(page.getByRole("status").filter({hasText:copy.duplicate})).toHaveCount(0);
    if(["de","ja","ru"].includes(language)) await page.screenshot({path:info.outputPath("stores-"+language+".png")});
    expect(writes).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
  });
}

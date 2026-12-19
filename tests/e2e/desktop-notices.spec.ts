import {expect, test, type Page} from "@playwright/test";
import {desktopPreview} from "./fixtures/desktopPreview";

// Simulate the existing Windows event and command, never a real system click.
async function openNotice(page:Page,name:string){
  await expect.poll(()=>page.evaluate(value=>
    (window as Window & {simulateNotice:(name:string)=>boolean}).simulateNotice(value),name
  )).toBe(true);
}

test("Desktop notification destinations respect an open Settings dialog and its keyboard focus",async({page})=>{
  await desktopPreview(page,1024,768,"light");
  await page.goto("/library");
  await expect(page.locator(".yomi-sidebar")).toBeVisible();
  await openNotice(page,"noticesettings");
  await expect(page).toHaveURL(/\/settings\/library#system-notifications$/);
  const settings=page.getByRole("dialog",{name:"Settings",exact:true});
  await expect(settings).toBeVisible();
  const search=settings.getByRole("combobox",{name:"Search settings",exact:true});
  await search.fill("Privacy");
  await search.press("ArrowDown");
  const active=await search.getAttribute("aria-activedescendant");
  expect(active).toBeTruthy();
  await openNotice(page,"updates");
  const confirm=page.getByRole("alertdialog",{name:"Open this notification?"});
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole("button",{name:"Stay here"})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(settings).toBeVisible();
  await expect(search).toHaveValue("Privacy");
  await expect(search).toBeFocused();
  await expect(search).toHaveAttribute("aria-activedescendant",active!);
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(settings).toBeVisible();
  await openNotice(page,"updates");
  await confirm.getByRole("button",{name:"Open",exact:true}).press("Enter");
  await expect(page).toHaveURL(/\/updates$/);
  await expect(settings).toHaveCount(0);
  await openNotice(page,"serverqueue");
  await expect(page).toHaveURL(/\/downloads#server$/);
});

test("Desktop notifications leave an active reading session in place until confirmed",async({page})=>{
  await desktopPreview(page,1440,900,"dark");
  await page.goto("/reader/20002");
  await expect(page.getByRole("region",{name:"Reading surface"})).toHaveAttribute("aria-busy","false");
  await openNotice(page,"backupsettings");
  const confirm=page.getByRole("alertdialog",{name:"Open this notification?"});
  await confirm.getByRole("button",{name:"Stay here"}).press("Enter");
  await expect(confirm).toHaveCount(0);
  await expect(page).toHaveURL(/\/reader\/20002$/);
  await openNotice(page,"backupsettings");
  await confirm.getByRole("button",{name:"Open",exact:true}).press("Enter");
  await expect(page).toHaveURL(/\/settings\/backup$/);
  await expect(page.getByRole("dialog",{name:"Settings",exact:true})).toBeVisible();
});

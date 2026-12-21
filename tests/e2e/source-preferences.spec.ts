import { chooseOption } from "./fixtures/themedSelect";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { installTrackerFixture, trackerFixture } from "./fixtures/tracking";
test.use({ serviceWorkers: "block" });
const id = "6247824327199706550";
async function preferences(page: Page, reject = false) {
  await installTrackerFixture(page, [trackerFixture()]);
  const fields = [
    { __typename: "EditTextPreference", key: "internal", title: "Hidden preference", visible: false, enabled: true, valueString: "hidden" },
    { __typename: "MultiSelectListPreference", key: "languages", title: "Preferred languages", visible: true, enabled: true, entries: ["English", "Japanese"], entryValues: ["en", "ja"], valueStrings: ["en"] },
    { __typename: "SwitchPreference", key: "quality", title: "High quality", visible: true, enabled: true, valueBool: false },
    { __typename: "ListPreference", key: "format", title: "Page format", visible: true, enabled: false, entries: ["Original"], entryValues: ["original"], valueString: "original" },
    { __typename: "EditTextPreference", key: "password", title: "Source password", visible: true, enabled: true, valueString: "fixture-secret" },
  ];
  const changes: any[] = [];
  await page.route("**/api/graphql", async (route) => {
    const request = route.request().postDataJSON(); let data;
    if (request.operationName === "GetSourcePreferences") data = { source: { id, name: "Source settings fixture", isConfigurable: true, preferences: fields } };
    else if (request.operationName === "UpdateSourcePreference") { const input = request.variables.input; changes.push(input); const field = fields[input.change.position]; if (!reject) { if (input.change.multiSelectState) field.valueStrings = [...input.change.multiSelectState].reverse(); if (input.change.switchState !== undefined) field.valueBool = input.change.switchState; if (input.change.editTextState !== undefined) field.valueString = input.change.editTextState; } data = { updateSourcePreference: { source: { id }, preferences: fields } }; }
    else return route.fallback(); await route.fulfill({ json: { data } });
  });
  return { changes, fields };
}
test("multi-choice source preferences retain hidden positions and confirm the full set", async ({ page }) => {
  const state = await preferences(page); await page.goto(`/browse/source/${id}/settings`);
  await expect(page.getByText("Hidden preference", { exact: true })).toHaveCount(0); await page.getByRole("checkbox", { name: "Japanese", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Japanese", exact: true })).toBeChecked(); await expect(page.getByText("Source preference confirmed.", { exact: true })).toBeVisible();
  expect(state.changes[0]).toEqual({ source: id, change: { position: 1, multiSelectState: ["en", "ja"] } });
  await expect(page.getByRole("combobox", { name: "Page format", exact: true })).toBeDisabled();
});
test("unconfirmed source values keep the draft and previous preference available", async ({ page }) => {
  await preferences(page, true); await page.goto(`/browse/source/${id}/settings`); await page.getByRole("checkbox", { name: "High quality", exact: true }).click(); await expect(page.getByRole("alert")).toContainText("wasn’t confirmed"); await expect(page.getByRole("checkbox", { name: "High quality", exact: true })).not.toBeChecked();
  await page.getByLabel("Source password", { exact: true }).fill("new-private-value"); await page.getByRole("button", { name: "Save Source password", exact: true }).click(); await expect(page.getByLabel("Source password", { exact: true })).toHaveValue("new-private-value");
});
test("source preference controls are labelled and sensitive values remain masked", async ({ page }) => {
  await preferences(page); await page.goto(`/browse/source/${id}/settings`); await expect(page.getByLabel("Source password", { exact: true })).toHaveAttribute("type", "password"); expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
test("extension catalogs load beyond the first page and expose publisher and content state", async ({ page }) => {
  await installTrackerFixture(page, [trackerFixture()]); const cursors: unknown[] = [];
  const row = (name: string) => ({ pkgName: name, name, lang: "en", isInstalled: false, isNsfw: false, isObsolete: name === "Third extension", contentWarning: name === "Third extension" ? "MIXED" : "SAFE", hasUpdate: false, versionName: "1.0", extensionStore: { name: "Example publisher", indexUrl: "https://extensions.example/repo.json" } });
  await page.route("**/api/graphql", async (route) => { const request = route.request().postDataJSON(); if (request.operationName !== "GetExtensions") return route.fallback(); const after = request.variables?.after; cursors.push(after ?? null); await route.fulfill({ json: { data: { extensions: { totalCount: 3, nodes: after ? [row("Third extension")] : [row("First extension"), row("Second extension")], pageInfo: { hasNextPage: !after, endCursor: after ? null : "next" } } } } }); });
  await page.goto("/extensions"); await expect(page.getByText("Third extension", { exact: true })).toBeVisible(); await expect(page.getByText("3 total", { exact: true })).toBeVisible(); await expect(page.getByText("Mixed content", { exact: true })).toBeVisible(); await expect(page.getByText("No longer listed", { exact: true })).toBeVisible(); expect([...new Set(cursors)]).toEqual([null, "next"]);
  await page.getByRole("textbox", { name: "Search extensions", exact: true }).fill("Third");
  await expect(page.getByText("1 matching", { exact: true })).toBeVisible();
  await expect(page.getByText("First extension", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Third extension", { exact: true })).toBeVisible();
});

test("a replaced source field cannot inherit a draft or a revealed password",async({page})=>{
  const {fields,changes}=await preferences(page);
  await page.goto(`/browse/source/${id}/settings`);
  const previous=page.getByLabel("Source password",{exact:true});
  await previous.fill("private-draft");
  await page.getByRole("button",{name:"Show Source password"}).click();
  await expect(previous).toHaveAttribute("type","text");
  Object.assign(fields[4],{key:"token",title:"Access token",valueString:"replacement-value"});
  await page.getByRole("checkbox",{name:"High quality"}).click();
  const replacement=page.getByLabel("Access token",{exact:true});
  await expect(replacement).toHaveAttribute("type","password");
  await expect(replacement).toHaveValue("replacement-value");
  await expect(page.getByRole("button",{name:"Save Access token"})).toBeDisabled();
  expect(changes).toEqual([{source:id,change:{position:2,switchState:true}}]);
});

test("changed source choices cannot overwrite a newer preference",async({page})=>{
  const {fields,changes}=await preferences(page);
  await page.goto(`/browse/source/${id}/settings`);
  const choice=page.getByRole("checkbox",{name:"Japanese"});
  await expect(choice).not.toBeChecked();
  Object.assign(fields[1],{valueStrings:["fr"],entries:["French","Japanese"],entryValues:["fr","ja"]});
  await choice.click();
  await expect(page.getByRole("alert")).toContainText("wasn’t confirmed");
  expect(changes).toEqual([]);
});

for (const [language,save,reload,mask] of [
  ["en","Save","Reload settings","Show"],["de","Speichern","Einstellungen neu laden","Anzeigen"],
  ["fr","Enregistrer","Recharger les paramètres","Afficher"],["es","Guardar","Recargar ajustes","Mostrar"],
  ["it","Salva","Ricarica impostazioni","Mostra"],["pt","Salvar","Recarregar opções","Mostrar"],
  ["ru","Сохранить","Обновить настройки","Показать"],["ja","保存","設定を再読み込み","表示"],
  ["ko","저장","설정 새로고침","표시"],["zh","保存","重新加载设置","显示"],
]) test("source settings keep a rejected draft only in its original field · "+language,async({page})=>{
  const {changes}=await preferences(page,true);
  await page.setViewportSize({width:1024,height:768});
  await page.goto("/settings/appearance");
  await chooseOption(page.locator("#appearance-language"),language);
  await expect(page.locator("html")).toHaveAttribute("lang",language);
  await page.goto(`/browse/source/${id}/settings`);
  const input=page.getByLabel("Source password",{exact:true});
  await expect(page.getByRole("button",{name:mask+" Source password",exact:true})).toBeVisible();
  const chunks=await page.evaluate(()=>performance.getEntriesByType("resource")
    .flatMap(entry=>entry.name.match(/\/(DiscoverCopy|DiscoverControls|discover-\w\w)-/)?.[1]??[]));
  expect(chunks.sort()).toEqual(language==="en"?["DiscoverCopy"]:["DiscoverCopy","discover-"+language]);
  await input.fill("draft-only");
  const reveal=page.getByRole("button",{name:mask+" Source password",exact:true});
  await reveal.click();
  await expect(input).toHaveAttribute("type","text");
  await page.getByRole("button",{name:save+" Source password",exact:true}).click();
  const retry=page.getByRole("button",{name:reload,exact:true});
  await expect(retry).toBeVisible();
  await retry.press("Enter");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(input).toHaveAttribute("type","password");
  await expect(input).toHaveValue("draft-only");
  await expect(input).toBeFocused();
  await expect(page.getByRole("button",{name:save+" Source password",exact:true})).toBeEnabled();
  expect(changes).toHaveLength(1);
});

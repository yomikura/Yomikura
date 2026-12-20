import {desktopPreview} from "./fixtures/desktopPreview";
import { expect, test, type Page } from "@playwright/test";
import { mockSdk } from "../../src/api/graphql/mockSdk";

async function sourceFixture(page: Page, fail = false, language="en", number=1) {
  let initialized = false;
  let failing = fail;
  let fetches = 0;
  let discoverCount = 0;
  const chapter = { id: 20002, name: "A chapter ready to read", chapterNumber: number, sourceOrder: 1, isRead: false, isBookmarked: false, isDownloaded: false, scanlator: "Source", uploadDate: "2026-10-25" };
  await page.addInitScript(language => localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: { language, mockMode: false, serverBaseUrl: "http://127.0.0.1:45679", connectionStatus: "connected" } })),language);
  await page.route("**/api/graphql", async (route) => {
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const name = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    let data: unknown;
    if (name === "GetMangaDetails") {
      const base = await mockSdk.GetMangaDetails({ id: 10002 });
      data = { manga: { ...base.manga, initialized, title: "Newly discovered story", status: initialized ? "ONGOING" : "UNKNOWN", author: initialized ? "A story author" : null, description: initialized ? "A complete description fetched from the source." : null, genre: initialized ? ["Adventure"] : [], chapters: { nodes: discoverCount ? [chapter] : [] } } };
    } else if (name === "FetchMangaDetails") {
      fetches++;
      if (failing) return route.fulfill({ status: 503, json: { errors: [{ message: "Source temporarily unavailable" }] } });
      initialized = true;
      data = { fetchManga: { manga: { id: 10002, initialized } } };
    } else if (name === "FetchChapters") {
      discoverCount++;
      data = { fetchChapters: { chapters: [{ id: chapter.id }] } };
    }
    else {
      const method = (mockSdk as unknown as Record<string, (args: unknown) => Promise<unknown>>)[name];
      data = method ? await method(variables) : { __typename: "Query" };
    }
    await route.fulfill({ json: { data } });
  });
  return { fetches: () => fetches, discoveries: () => discoverCount, recover: () => { failing = false; } };
}

test("a new source title loads its author, description and status without blocking chapters", async ({ page }) => {
  const source = await sourceFixture(page);
  await page.goto("/manga/10002");
  await expect(page.getByText("A story author", { exact: true })).toBeVisible();
  await expect(page.getByText("A complete description fetched from the source.", { exact: true })).toBeVisible();
  await expect(page.getByText("Ongoing", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /^A chapter ready to read/ })).toBeVisible();
  await expect(page.getByText("UNKNOWN", { exact: true })).toHaveCount(0);
  expect(source.fetches()).toBe(1);
  await page.reload();
  await expect(page.getByText("A story author", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /^A chapter ready to read/ })).toBeVisible();
  expect(source.fetches()).toBe(1);
  expect(source.discoveries()).toBe(1);
});

test("detail-fetch failure leaves chapters available and offers a working retry", async ({ page }) => {
  const source = await sourceFixture(page, true);
  await page.goto("/manga/10002");
  await expect(page.getByRole("button", { name: "Retry book details", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /^A chapter ready to read/ })).toBeVisible();
  expect(source.fetches()).toBe(1);
  source.recover();
  await page.getByRole("button", { name: "Retry book details", exact: true }).click();
  await expect(page.getByText("A story author", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry book details", exact: true })).toHaveCount(0);
  expect(source.fetches()).toBe(2);
});

for(const desktop of [false,true])test("German metadata, fractional chapters and keyboard return · Desktop "+desktop,async({page},info)=>{
  if(desktop)await desktopPreview(page,1024,768,"dark","de");
  else await page.setViewportSize({width:1280,height:800});
  await sourceFixture(page,false,"de",1.5);
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async(value:string)=>{
      document.body.dataset.copied=value;
    }}});
  });
  await page.goto("/manga/10002");
  await expect(page.getByText("Laufend",{exact:true})).toBeVisible();
  await expect(page.locator("a.yomi-book-read")).toContainText("Kap. 1,5");
  await expect(page.getByRole("link",{name:"Zurück zu Bibliothek",exact:true})).toBeVisible();
  const preview=page.getByRole("button",{name:"Cover ansehen"});
  await preview.press("Enter");
  const dialog=page.getByRole("dialog",{name:"Covervorschau"});
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(preview).toBeFocused();
  const more=page.getByRole("button",{name:"Weitere Buchaktionen"});
  await more.press("Enter");
  const copy=page.getByRole("button",{name:"Titel kopieren",exact:true});
  await expect(copy).toBeVisible();
  await expect(page.getByRole("button",{name:desktop?"Windows-Verknüpfung speichern":"Direktlink zum Buch erstellen"})).toBeVisible();
  await page.screenshot({path:info.outputPath("details-de.png")});
  await copy.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-copied","Newly discovered story");
  await expect(more).toBeFocused();
  const add=page.getByRole("button",{name:"Tag hinzufügen",exact:true});
  await add.press("Enter");
  const input=page.getByRole("textbox",{name:"Tag-Name"});
  await expect(input).toBeFocused();
  await input.fill("قمر");
  await expect(input).toHaveCSS("direction","rtl");
  await input.press("Escape");
  await expect(add).toBeFocused();
  const filters=page.getByRole("button",{name:"Kapitelsuche und Filter"});
  await filters.press("Enter");
  const search=page.getByRole("searchbox",{name:"Kapitel suchen"});
  await search.fill("#1,5");
  await expect(page.locator(".yomi-chapter-row")).toHaveCount(1);
  await search.press("Escape");
  await expect(filters).toBeFocused();
  await filters.press("Enter");
  await expect(search).toHaveValue("#1,5");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
});

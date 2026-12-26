import { goToReaderPage } from "../../scripts/fixtures/reader-controls.mjs";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir } from "node:fs/promises";
import { mockSdk } from "../../src/api/graphql/mockSdk";
import { chapterConnection } from "./fixtures/chapterConnection";

const backend = "http://127.0.0.1:45676";
const title = "Chapter ending fixture";
const picture = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="700"><rect width="600" height="700" fill="#264653"/></svg>';

async function fixture(page: Page, options: { language?: string; failLastPage?: boolean; failMiddlePage?: boolean; filteredNext?: boolean; lightPalette?: string; autoAdvance?: boolean; gap?: boolean; paged?: boolean; infinite?: boolean; skipIntermediate?: boolean; filteredPrevious?: boolean; firstOnly?: boolean; mode?: "LTR" | "RTL" | "VERTICAL"; flow?: boolean } = {}) {
  let includeNext = options.filteredNext || options.autoAdvance || options.gap || options.skipIntermediate;
  const next = options.gap || options.skipIntermediate ? 62 : 60;
  const listedChapters = () => [
    ...(options.filteredPrevious ? [{ id: 11, chapterNumber: 58, name: "Chapter 58", sourceOrder: 58, isRead: true }] : []),
    { id: 12, chapterNumber: 59, name: "Chapter 59", sourceOrder: 59, isRead: read },
    ...(includeNext ? [{ id: 13, chapterNumber: next, name: `Chapter ${next}`, sourceOrder: options.skipIntermediate ? 61 : 60, isRead: !!options.filteredNext }] : []),
    ...(options.skipIntermediate ? [{ id: 14, chapterNumber: 60, name: "Chapter 60", sourceOrder: 60, isRead: true }] : []),
  ];
  const pageRequests: number[] = [];
  const pageCount = options.failMiddlePage ? 3 : 2;
  let failSecondPage = options.failLastPage || options.failMiddlePage;
  let currentPage = 0, read = false;
  const patches: { isRead?: boolean; lastPageRead?: number }[] = [];
  await page.addInitScript(({ backend, language, filteredNext, lightPalette, autoAdvance, paged, infinite, mode, flow }) => {
    localStorage.setItem("yomikura-library-sessions-v1", JSON.stringify({ [backend]: { marker: "11111111-1111-4111-8111-111111111111" } }));
    localStorage.setItem("yomikura-settings", JSON.stringify({ state: {
      language, serverBaseUrl: backend, mockMode: false, connectionStatus: "connected", readerMode: mode ?? (paged ? "LTR" : "WEBTOON"), pageTransition: "none", infiniteChapterReading: infinite, autoDownloadCount: 0, autoDeleteReadChapters: false,
      themeMode: lightPalette ? "light" : "dark", colorPalette: lightPalette || "ember",
      experience: { reader: { pauseBetweenChapters: !autoAdvance, skipRead: filteredNext, continuous: flow } },
    }, version: 0 }));
  }, { backend, language: options.language ?? "en", filteredNext: !!(options.filteredNext || options.skipIntermediate || options.filteredPrevious), lightPalette: options.lightPalette, autoAdvance: options.autoAdvance, paged: !!options.paged, infinite: !!options.infinite, mode:options.mode, flow:!!options.flow });
  await page.route(`${backend}/api/graphql`, async (route) => {
    const { query, variables = {}, operationName } = route.request().postDataJSON();
    const operation = operationName || /\b(?:query|mutation)\s+(\w+)/.exec(query)?.[1] || "ConnectionTest";
    const id = variables.id ?? variables.input?.chapterId ?? variables.input?.id;
    let data: unknown;
    if (operation === "GetHistory" && options.firstOnly) data = { chapters: { nodes: [], pageInfo: { hasNextPage: false }, totalCount: 0 } };
    else if (operation === "GetMangaDetails" && options.firstOnly) {
      const base = await mockSdk.GetMangaDetails({ id });
      data = { manga: { ...base.manga, title, inLibrary: false, categories: { nodes: [] } } };
    }
    else if (operation === "GetChapter") data = { chapter: {
      ...listedChapters().find((chapter) => chapter.id === id),
      mangaId: 42, pageCount,
      isBookmarked: false, isDownloaded: false, lastPageRead: id === 12 ? currentPage : 0,
      manga: { title, chapters: { edges: listedChapters().map((node) => ({ node })) } },
    } };
    else if (operation === "GetReadingChapters") data = chapterConnection(42, listedChapters());
    else if (operation === "FetchChapterPages") {
      pageRequests.push(id);
      const sourceOrder = listedChapters().find((chapter) => chapter.id === id)?.sourceOrder;
      data = { fetchChapterPages: { pages: Array.from({ length: pageCount }, (_, index) => `${backend}/api/v1/manga/42/chapter/${sourceOrder}/page/${index}`) } };
    }
    else if (operation === "UpdateChapterProgress") {
      const patch = variables.input.patch;
      if (id === 12) {
        patches.push(patch);
        read = patch.isRead ?? read; currentPage = patch.lastPageRead ?? currentPage;
      }
      data = { updateChapter: { chapter: { id, isRead: id === 12 ? read : patch.isRead, lastPageRead: id === 12 ? currentPage : patch.lastPageRead } } };
    } else {
      const method = (mockSdk as unknown as Record<string, (input: unknown) => Promise<unknown>>)[operation];
      if (!method) throw new Error(`Unhandled reader-end fixture operation ${operation}`);
      data = await method(variables);
    }
    await route.fulfill({ json: { data } });
  });
  await page.route(`${backend}/api/v1/manga/42/chapter/*/page/*`, (route) => {
    if (failSecondPage && /\/page\/1(?:\?|$)/.test(route.request().url())) return route.abort("failed");
    return route.fulfill({ contentType: "image/svg+xml", body: options.firstOnly ? picture.replace('height="700"', 'height="2600"') : picture });
  });
  await page.goto("/reader/12");
  await expect(page.getByText("Chapter 59", { exact: true }).first()).toBeVisible();
  if (!options.firstOnly) await goToReaderPage(page, 2);
  if (options.language) {
    await expect(page.locator("[data-reader-session] [id^=reader-page-] img").first()).toHaveCSS("opacity","1");
  } else if (!failSecondPage) {
    await expect(page.getByRole("region", { name: "Reading surface", exact: true })).toHaveAttribute("aria-busy", "false");
    await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: options.firstOnly ? "Page 1" : "Page 2", exact: true })).toHaveCSS("opacity", "1");
  }
  return { addNext: () => { includeNext = true; }, restoreSecondPage: () => { failSecondPage = false; }, patches, pageRequests };
}

test("the confirmed latest chapter has a meaningful ending and can discover a later chapter", async ({ page }) => {
  const data = await fixture(page);
  const ending = page.getByRole("region", { name: "Chapter end", exact: true });
  await ending.scrollIntoViewIfNeeded();
  await expect(ending.getByText("Finished", { exact: true })).toBeVisible();
  await expect(ending.getByText("There’s no next chapter.", { exact: true })).toBeVisible();
  await page.mouse.wheel(0, 100000);
  await expect(ending.getByText("There’s no next chapter.", { exact: true })).toBeInViewport();
  await expect(ending.getByRole("link", { name: "View chapters", exact: true })).toHaveAttribute("href", "/manga/42");
  await expect.poll(() => data.patches.some((patch) => patch.isRead === true)).toBe(true);

  data.addNext();
  await ending.getByRole("button", { name: "Check chapter list", exact: true }).click();
  await expect(ending.getByText("There’s no next chapter.", { exact: true })).toHaveCount(0);
  await expect(ending.getByText("Next chapter", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Next", exact: true })).toHaveAttribute("href", "/reader/13");
  await expect(page.getByText("2 of 2 pages", { exact: true })).toBeVisible();
});

test("a filtered next chapter is not announced as the source's last chapter", async ({ page }) => {
  await fixture(page, { filteredNext: true });
  const ending = page.getByRole("region", { name: "Chapter end", exact: true });
  await ending.scrollIntoViewIfNeeded();
  await expect(ending.getByText("No next chapter in this reading list.", { exact: true })).toBeVisible();
  await expect(ending.getByText("There’s no next chapter.", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Next", exact: true })).toHaveCount(0);
});

for (const palette of ["ember", "sakura", "forest", "moonstone"]) {
  test(`the chapter ending has readable light-${palette} text on a black reading canvas`, async ({ page }) => {
    await fixture(page, { lightPalette: palette });
    const ending = page.getByRole("region", { name: "Chapter end", exact: true });
    await ending.scrollIntoViewIfNeeded();
    await expect(ending.getByText("Finished", { exact: true })).toBeVisible();
    await expect(ending.getByText("There’s no next chapter.", { exact: true })).toBeInViewport();
    const contrast = await new AxeBuilder({ page }).include('[aria-label="Chapter end"]').withRules(["color-contrast"]).analyze();
    expect(contrast.violations).toEqual([]);
    await mkdir(".cache/reader-release-review", { recursive: true });
    await page.screenshot({ path: `.cache/reader-release-review/reader-end-light-${palette}.png` });
  });
}

test("a failed final image never becomes a finished chapter announcement", async ({ page }) => {
  const data = await fixture(page, { failLastPage: true });
  await expect(page.getByText("Failed to load page 2", { exact: true })).toBeVisible({ timeout: 15000 });
  const ending = page.getByRole("region", { name: "Chapter end", exact: true });
  await ending.scrollIntoViewIfNeeded();
  await expect(ending.getByText("Some pages couldn’t be loaded.", { exact: true })).toBeVisible();
  await expect(ending.getByText("Finished", { exact: true })).toHaveCount(0);
  await expect(ending.getByText("There’s no next chapter.", { exact: true })).toHaveCount(0);
  expect(data.patches.every((patch) => patch.isRead !== true)).toBe(true);
});

test("a failed middle image allows a later position to save without reading completion, then retry allows completion", async ({ page }) => {
  const data = await fixture(page, { failMiddlePage: true });
  const failed = page.getByText("Failed to load page 2", { exact: true });
  await expect(failed).toBeVisible({ timeout: 15_000 });
  await goToReaderPage(page, 3);
  const ending = page.getByRole("region", { name: "Chapter end", exact: true });
  await ending.scrollIntoViewIfNeeded();
  await expect(ending.getByText("Some pages couldn’t be loaded.", { exact: true })).toBeVisible();
  await expect.poll(() => data.patches.some((patch) => patch.lastPageRead === 2)).toBe(true);
  expect(data.patches.every((patch) => patch.isRead !== true)).toBe(true);

  data.restoreSecondPage();
  await failed.scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(failed).toHaveCount(0);
  await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 2", exact: true })).toHaveCSS("opacity", "1");
  await goToReaderPage(page, 3);
  // Wait for the thumbnail jump to finish before scrolling past the last page.
  // Otherwise its next animation frame can undo the scroll to the ending.
  await expect(page.getByRole("region", { name: "Reading surface", exact: true })).toHaveAttribute("aria-busy", "false");
  await ending.scrollIntoViewIfNeeded();
  await page.mouse.move(640, 320);
  await page.mouse.wheel(0, 100000);
  await expect(ending.getByRole("heading", { name: "Chapter 59", exact: true })).toBeInViewport();
  await expect(ending.getByText("Finished", { exact: true })).toBeVisible();
  await expect.poll(() => data.patches.filter((patch) => patch.isRead === true)).toHaveLength(1);
});

test("leaving the bottom cancels the pending long-strip automatic transition", async ({ page }) => {
  await fixture(page, { autoAdvance: true });
  await page.clock.install();
  const scroll = (atEnd: boolean) => page.evaluate(async (bottom) => {
    window.scrollTo({ top: bottom ? document.documentElement.scrollHeight : 0, behavior: "instant" });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }, atEnd);

  await scroll(true);
  await page.clock.runFor(200);
  await scroll(false);
  await page.clock.runFor(900);
  await expect(page).toHaveURL(/\/reader\/12$/);

  await scroll(true);
  await page.clock.runFor(1000);
  await expect(page).toHaveURL(/\/reader\/13$/);
});

const gapWarning = "2 possible missing chapters detected";

test("paged reader asks before crossing a numeric chapter gap with keyboard or Next", async ({ page }) => {
  const data = await fixture(page, { paged: true, gap: true });
  const next = page.getByRole("button", { name: "Next", exact: true });
  await expect(next).toBeVisible();
  await page.getByRole("region", { name: "Reading surface", exact: true }).press("ArrowRight");
  const warning = page.getByRole("alertdialog", { name: gapWarning });
  await expect(warning.getByRole("button", { name: "Stay here" })).toBeFocused();
  await warning.getByRole("button", { name: "Stay here" }).click();
  await expect(warning).toHaveCount(0);
  await expect(page).toHaveURL(/\/reader\/12$/);
  expect(data.pageRequests).not.toContain(13);

  await next.click();
  await warning.getByRole("button", { name: "Continue reading" }).click();
  await expect(page).toHaveURL(/\/reader\/13$/);
  await expect(page.getByText("Chapter 62", { exact: true }).first()).toBeVisible();
});

for (const infinite of [true, false]) {
  test(`a long-strip chapter gap blocks ${infinite ? "prefetch and append" : "timed transition"} until Continue`, async ({ page }) => {
    const data = await fixture(page, { autoAdvance: true, gap: true, infinite });
    const ending = page.getByRole("region", { name: "Chapter end", exact: true });
    await page.clock.install();
    await ending.scrollIntoViewIfNeeded();
    await expect(ending.getByText(gapWarning)).toBeVisible();
    await page.clock.runFor(1200);
    await expect(page).toHaveURL(/\/reader\/12$/);
    expect(data.pageRequests).not.toContain(13);

    await ending.getByRole("button", { name: "Continue reading" }).click();
    await expect(page).toHaveURL(/\/reader\/13$/);
    await page.clock.runFor(500);
    await expect(page.getByText("Chapter 62", { exact: true }).first()).toBeVisible();
  });
}

test("a chapter hidden by the read filter does not trigger a numeric gap warning", async ({ page }) => {
  await fixture(page, { skipIntermediate: true, paged: true });
  const next = page.getByRole("link", { name: "Next", exact: true });
  await expect(next).toHaveAttribute("href", "/reader/13");
  await next.click();
  await expect(page).toHaveURL(/\/reader\/13$/);
  await expect(page.getByRole("alertdialog", { name: gapWarning })).toHaveCount(0);
});

for (const paged of [true, false]) {
  test(`the chapter start keeps page one and its History heart in ${paged ? "paged" : "long-strip"} mode`, async ({ page }) => {
    const data = await fixture(page, { firstOnly: true, paged });
    await expect.poll(() => data.patches.some((patch) => patch.lastPageRead === 0 && patch.isRead === false)).toBe(true);
    const patchCount = data.patches.length;
    const start = page.getByRole("region", { name: "Chapter start", exact: true });
    if (paged) {
      await page.getByRole("region", { name: "Reading surface", exact: true }).press("ArrowLeft");
    } else {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    }
    await expect(start.getByText("Chapter 59", { exact: true })).toBeInViewport();
    await expect(start.getByText("There’s no previous chapter.", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/reader\/12$/);
    await expect(page.locator('[id^="reader-page-"]').getByRole("img", { name: "Page 1", exact: true })).toBeInViewport();
    await page.goto("/history");
    await page.getByRole("button", { name: `Add ${title} to library`, exact: true }).click();
    const categories = page.getByRole("dialog", { name: "Add to library", exact: true });
    await expect(categories.getByRole("button", { name: "Save to library", exact: true })).toBeEnabled();
    await categories.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(data.patches).toHaveLength(patchCount);
    expect(data.patches.every((patch) => patch.lastPageRead === 0 && patch.isRead === false)).toBe(true);
  });
}

test("an earlier filtered chapter does not make the current chapter the first source chapter", async ({ page }) => {
  await fixture(page, { firstOnly: true, paged: true, filteredPrevious: true });
  await page.getByRole("region", { name: "Reading surface", exact: true }).press("ArrowLeft");
  const start = page.getByRole("region", { name: "Chapter start", exact: true });
  await expect(start.getByText("No previous chapter in this reading list.", { exact: true })).toBeVisible();
  await expect(start.getByText("There’s no previous chapter.", { exact: true })).toHaveCount(0);
});

test("Pause at the strip boundary survives another scroll event and resumes only on request",async({page})=>{
  await fixture(page,{autoAdvance:true});
  await page.clock.install();
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:"Scroll",exact:true}).click();
  await page.getByRole("button",{name:"Start Scroll",exact:true}).click();
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  await page.clock.runFor(150);
  await page.getByRole("button",{name:"Pause Scroll",exact:true}).click();
  await page.evaluate(()=>window.dispatchEvent(new Event("scroll")));
  await page.clock.runFor(1200);
  await expect(page).toHaveURL(/reader\/12$/);
  await page.getByRole("button",{name:"Start Scroll",exact:true}).click();
  await page.clock.runFor(1100);
  await expect(page).toHaveURL(/reader\/13$/);
});

for (const paged of [false, true]) {
  test(`the ending stays compact and clear of the seek bar in ${paged ? "paged" : "long strip"} mode`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 640 });
    await fixture(page, { paged, lightPalette: "ember" });
    const ending = page.getByRole("region", { name: "Chapter end", exact: true });
    await expect(page.locator("[data-reader-page-previews]")).toHaveAttribute("aria-expanded", "false");
    for (const width of [1280, 1024]) {
      await page.setViewportSize({ width, height: width === 1024 ? 768 : 640 });
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
      await expect(ending).toBeInViewport({ ratio: 0.99 });
      const bounds = await ending.boundingBox();
      expect(bounds!.height).toBeLessThan(175);
      expect(bounds!.width).toBeLessThanOrEqual(448);
      const seek = page.locator(".yomi-reader-seek");
      await expect(seek).toBeVisible();
      expect(bounds!.y + bounds!.height).toBeLessThan((await seek.boundingBox())!.y);
      await ending.getByRole("button", { name: "Check chapter list" }).click({ trial: true });
      await ending.getByRole("link", { name: "View chapters" }).click({ trial: true });
    }
  });
}

test("a queued automatic turn cannot replace a newer destination", async ({ page }) => {
  await fixture(page, { autoAdvance:true });
  await page.clock.install();
  await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:"instant"}));
  await page.clock.runFor(200);
  await page.evaluate(()=>history.pushState({key:"departed",idx:history.state.idx+1},"","/library"));
  await page.clock.runFor(1000);
  await expect(page).toHaveURL(/\/library$/);
});

for(const [language,label,none,filtered] of [
  [
    "en",
    "Chapter start",
    "There’s no previous chapter.",
    "No previous chapter in this reading list."
  ],
  [
    "de",
    "Kapitelanfang",
    "Es gibt kein vorheriges Kapitel.",
    "In dieser Leseliste gibt es kein früheres Kapitel."
  ],
  [
    "es",
    "Inicio del capítulo",
    "No hay un capítulo anterior.",
    "No hay un capítulo anterior en esta lista de lectura."
  ],
  [
    "fr",
    "Début du chapitre",
    "Il n’y a pas de chapitre précédent.",
    "Aucun chapitre précédent dans cette liste de lecture."
  ],
  [
    "it",
    "Inizio capitolo",
    "Non ci sono capitoli precedenti.",
    "Nessun capitolo precedente in questo elenco di lettura."
  ],
  [
    "pt",
    "Início do capítulo",
    "Não há capítulo anterior.",
    "Não há capítulo anterior nesta lista de leitura."
  ],
  [
    "ru",
    "Начало главы",
    "Предыдущей главы нет.",
    "В этом списке нет предыдущей главы."
  ],
  [
    "ja",
    "エピソードの冒頭",
    "前の話はありません。",
    "この読書リストに前の話はありません。"
  ],
  [
    "ko",
    "회차 시작",
    "이전 회차가 없습니다.",
    "이 읽기 목록에는 이전 회차가 없습니다."
  ],
  [
    "zh",
    "章节开头",
    "没有上一章。",
    "此阅读列表中没有上一章。"
  ]
]) for(const earlier of [false,true]) {
  test("localized chapter start preserves filters and page one · "+language+" filtered="+earlier,async({page},info)=>{
    await page.setViewportSize({width:1024,height:768});
    const data=await fixture(page,{language,firstOnly:true,paged:true,filteredPrevious:earlier});
    const start=page.getByRole("region",{name:label,exact:true});
    await expect(start).toHaveCount(0);
    await page.keyboard.press("ArrowLeft");
    const status = start.getByRole("status");
    const expectedBack: Record<string,string> = {
      en:"Back to reading",de:"Zurück zum Lesen",fr:"Reprendre la lecture",es:"Volver a la lectura",
      it:"Torna alla lettura",pt:"Voltar à leitura",ja:"読書に戻る",ko:"읽기로 돌아가기",zh:"返回阅读",ru:"К чтению"
    };
    await expect(page.locator(".reader-boundary").getByRole("button",{name:expectedBack[language],exact:true})).toBeVisible();
    await expect(status.getByText(earlier ? filtered : none, {exact:true})).toBeVisible();
    await expect(status.getByText(earlier ? none : filtered, {exact:true})).toHaveCount(0);
    await expect(start).toBeInViewport({ratio:1});
    await expect(page).toHaveURL(/\/reader\/12$/);
    await expect.poll(()=>data.patches.length).toBeGreaterThan(0);
    expect(data.patches.every(p=>p.lastPageRead===0 && p.isRead===false)).toBe(true);
    if(earlier && ["ru","de","ja"].includes(language))await page.screenshot({path:info.outputPath("start-"+language+".png")});
  });
}

for (const mode of ["LTR", "RTL", "VERTICAL"] as const) {
  const previous = mode === "RTL" ? "ArrowRight" : mode === "LTR" ? "ArrowLeft" : "ArrowUp";
  const next = mode === "RTL" ? "ArrowLeft" : mode === "LTR" ? "ArrowRight" : "ArrowDown";
  const startSide = mode === "RTL" ? "right" : mode === "LTR" ? "left" : "top";
  const endSide = mode === "RTL" ? "left" : mode === "LTR" ? "right" : "bottom";
  for (const flow of mode === "VERTICAL" ? [false] : [false, true]) {
    test("reader edges follow " + mode + " continuous=" + flow, async ({ page }, info) => {
      await page.setViewportSize({width:1024, height:768});
      const data = await fixture(page, { firstOnly:true, paged:true, mode, flow });
      const session = page.locator("[data-reader-session]");
      const surface = page.getByRole("region", {name:"Reading surface",exact:true});
      const image = surface.getByRole("img",{name:"Page 1",exact:true}).first();
      await expect(image).toHaveCSS("opacity","1");
      await expect(surface.locator("[data-horizontal-strip]")).toHaveCount(flow ? 1 : 0);
      await surface.press(previous);
      const status = page.getByRole("region",{name:"Chapter start"});
      await expect(session).toHaveAttribute("data-edge",startSide);
      await expect(status).toContainText("There’s no previous chapter.");
      const panel = session.locator(".reader-boundary");
      const back = panel.getByRole("button",{name:"Back to reading",exact:true});
      await expect(back).toBeInViewport();
      await expect(panel).not.toContainText(/Page \d/i);
      await expect(page.getByText("1 of 2 pages",{exact:true})).toBeVisible();
      await expect(status).toBeInViewport({ratio:1});
      const location = async () => {
        const box = await status.boundingBox();
        return mode === "VERTICAL" ? box!.y + box!.height/2 < 384 :
          (box!.x + box!.width/2 < 512) === (mode === "LTR");
      };
      await expect.poll(location).toBe(true);
      await expect(image).toBeInViewport();
      await page.screenshot({path:info.outputPath("start-"+mode+".png"),animations:"disabled"});
      await surface.press(next);
      await expect(session).not.toHaveAttribute("data-edge",/.+/);
      await expect(image).toBeInViewport();
      expect(data.patches.every(p=>p.lastPageRead===0 && !p.isRead)).toBe(true);
      await surface.press(next);
      await expect(surface.getByRole("img",{name:"Page 2",exact:true})).toHaveCSS("opacity","1");
      await surface.press(next);
      const end = session.locator(".reader-boundary").getByRole("region",{name:"Chapter end"});
      await expect(session).toHaveAttribute("data-edge",endSide);
      await expect(end).toContainText("There’s no next chapter.");
      await expect(end.getByRole("button",{name:"Check chapter list"})).toBeInViewport({ratio:1});
      await expect(panel).not.toContainText(/Page \d/i);
      await expect(page.getByText("2 of 2 pages",{exact:true})).toBeVisible();
      await expect(back).toBeInViewport();
      await page.screenshot({path:info.outputPath("end-"+mode+".png"),animations:"disabled"});
      await back.click();
      await expect(panel).toHaveCount(0);
      await expect(surface).toBeFocused();
      await expect(page.getByText("2 of 2 pages",{exact:true})).toBeVisible();
      await surface.press(next);
      await expect(back).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(session.locator(".reader-boundary")).toHaveCount(0);
      await expect(surface).toBeFocused();
      await expect(page).toHaveURL(/reader\/12$/);
      await expect(surface.getByRole("img",{name:"Page 2",exact:true})).toBeInViewport();
    });
  }
}

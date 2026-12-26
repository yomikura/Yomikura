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


for (const [language,unavailable,wrong,unverified,changed,retry] of [
  ["en", "Book shortcut unavailable", "Switch to the library where you created this shortcut, then open it again.", "Couldn’t verify the book. Check your connection to the original library and try again.", "This shortcut no longer points to the original edition. Open the book in your library to create a new shortcut.", "Retry shortcut"],
  ["de", "Buchverknüpfung nicht verfügbar", "Wechsle zur Bibliothek, in der du die Verknüpfung erstellt hast, und öffne sie erneut.", "Buch nicht bestätigt. Prüfe die Verbindung zur ursprünglichen Bibliothek und versuche es erneut.", "Die Verknüpfung führt nicht mehr zur ursprünglichen Ausgabe. Öffne das Buch in deiner Bibliothek und erstelle eine neue Verknüpfung.", "Erneut versuchen"],
  ["es", "Acceso directo no disponible", "Cambia a la biblioteca donde creaste el acceso directo y vuelve a abrirlo.", "No se pudo verificar el libro. Comprueba la conexión con la biblioteca original y reintenta.", "El acceso directo ya no corresponde a la edición original. Abre el libro en tu biblioteca y crea otro acceso directo.", "Reintentar"],
  ["fr", "Raccourci indisponible", "Revenez à la bibliothèque où vous avez créé le raccourci, puis ouvrez-le à nouveau.", "Livre non vérifié. Vérifiez la connexion à la bibliothèque d’origine et réessayez.", "Ce raccourci ne mène plus à l’édition d’origine. Ouvrez le livre dans la bibliothèque pour en créer un autre.", "Réessayer"],
  ["it", "Collegamento non disponibile", "Passa alla libreria in cui hai creato il collegamento e riaprilo.", "Impossibile verificare il libro. Controlla la connessione alla libreria originale e riprova.", "Il collegamento non rimanda più all’edizione originale. Apri il libro nella libreria per crearne uno nuovo.", "Riprova"],
  ["ja", "ショートカットを利用できません", "作成時のライブラリに切り替えて、もう一度開いてください。", "作品を確認できません。元のライブラリへの接続を確認して再試行してください。", "元の版と一致しません。ライブラリで作品を開き、新しいショートカットを作成してください。", "再試行"],
  ["ko", "바로가기를 사용할 수 없습니다", "바로가기를 만든 서재로 전환한 후 다시 여세요.", "책을 확인할 수 없습니다. 원래 서재 연결을 확인하고 다시 시도하세요.", "원래 판본과 일치하지 않습니다. 서재에서 책을 열어 새 바로가기를 만드세요.", "다시 시도"],
  ["pt", "Atalho indisponível", "Mude para a biblioteca em que criou o atalho e abra-o novamente.", "Não foi possível verificar o livro. Confira a conexão com a biblioteca original e tente de novo.", "O atalho não leva mais à edição original. Abra o livro na biblioteca para criar outro atalho.", "Tentar de novo"],
  ["ru", "Ярлык книги недоступен", "Перейдите в библиотеку, где вы создали ярлык, и откройте его снова.", "Не удалось проверить книгу. Проверьте подключение к исходной библиотеке и повторите попытку.", "Ярлык больше не ведёт к исходному изданию. Откройте книгу в библиотеке и создайте новый ярлык.", "Повторить"],
  ["zh", "快捷方式不可用", "请切换到创建快捷方式时使用的书库，然后重新打开。", "无法确认书籍。请检查与原书库的连接后重试。", "快捷方式不再指向原版本。请在书库中打开这本书并创建新的快捷方式。", "重试"],
]) test("shortcut opens only a verified edition and isolates a delayed retry · "+language,async({page},info)=>{
  const server="http://127.0.0.1:45679", marker="11111111-1111-4111-8111-111111111111";
  const token="c".repeat(32), other="d".repeat(32);
  const record={server,marker,id:10002,source:"602",url:"/original"};
  await sourceFixture(page,false,language);
  await page.addInitScript(({record,token,other})=>{
    localStorage.setItem("yomikura-library-sessions-v1",JSON.stringify({[record.server]:{marker:record.marker}}));
    localStorage.setItem("yomikura-book-shortcut:"+token,JSON.stringify(record));
    localStorage.setItem("yomikura-book-shortcut:"+other,JSON.stringify({...record,marker:"22222222-2222-4222-8222-222222222222"}));
  },{record,token,other});
  let requests=0;
  let stage:"initial"|"retry"|"ready"="initial";
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve});
  await page.route("**/api/graphql",async route=>{
    const name=route.request().postDataJSON().operationName;
    if(name==="YomikuraLibraryIdentity")return route.fulfill({json:{data:{metas:{nodes:[{key:"yomikura.library.identity.v1",value:marker}]}}}});
    if(name!=="RecoverySourceBook")return route.fallback();
    requests++;
    if(stage==="initial")return route.fulfill({json:{errors:[{message:"Unavailable"}]}});
    if(stage==="retry")await held;
    await route.fulfill({json:{data:{manga:{id:10002,sourceId:"602",title:"Newly discovered story",url:stage==="retry"?"/replacement":"/original"}}}});
  });
  await page.goto("/open-book#"+other);
  const problem=page.locator(".yomi-route-empty");
  await expect(problem.getByRole("heading",{name:unavailable,exact:true})).toBeVisible();
  await expect(problem.getByRole("status")).toHaveText(wrong);
  expect(requests).toBe(0);
  await page.goto("about:blank");
  await page.goto("/open-book#"+token);
  await expect(problem.getByRole("status")).toHaveText(unverified);
  const initial=requests;
  expect(initial).toBeGreaterThan(0);
  stage="retry";
  const button=problem.getByRole("button",{name:retry,exact:true});
  try{
    await button.press("Enter");
    await expect.poll(()=>requests).toBe(initial+1);
    await page.keyboard.press("Enter");
  }finally{release()}
  await expect(problem.getByRole("status")).toHaveText(changed);
  await expect(button).toHaveCount(0);
  await expect(problem.getByRole("link")).toBeFocused();
  await expect(page).toHaveURL(new RegExp("/open-book#"+token+"$"));
  expect(requests).toBe(initial+1);
  if(["de","ru","ja"].includes(language))await page.screenshot({path:info.outputPath("shortcut-"+language+".png")});
  stage="ready";
  await page.reload();
  await expect(page).toHaveURL(/\/manga\/10002$/);
  expect(requests).toBeGreaterThan(initial+1);
});

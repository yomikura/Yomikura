import {desktopPreview} from "./fixtures/desktopPreview";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function demo(page: Page, reduced = false) {
  await page.addInitScript((reducedMotion) => {
    if (!localStorage.getItem("yomikura-settings")) localStorage.setItem("yomikura-settings", JSON.stringify({
      version: 0, state: { mockMode: true, reducedMotion, themeMode: "dark", colorPalette: "ember",
        serverBaseUrl: "http://127.0.0.1:4567", connectionStatus: "connected", autoDownloadCount: 0 },
    }));
  }, reduced);
  await page.route("**/api/graphql", route => route.abort());
}

test("Web utilities share the Settings row and return to the same shelf", async ({page}) => {
  await demo(page);
  await page.goto("/library");
  const utils = page.locator(".room-utilities");
  const quick = utils.getByRole("button", {name:"Quick Open"});
  const prefs = utils.getByRole("link", {name:"Settings"});
  await expect(quick).toBeVisible();
  await expect(prefs).toBeVisible();
  const a = await quick.boundingBox(), b = await prefs.boundingBox();
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(10);
  await quick.click();
  await expect(page.getByRole("combobox", {name:"Quick Open"})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(quick).toBeFocused();
  await prefs.click();
  const dialog = page.getByRole("dialog", {name:"Settings", exact:true});
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", {name:"Reader", exact:true}).click();
  const jump = dialog.getByRole("combobox", {name:"Jump to reader preferences"});
  await jump.press("Enter");
  await expect(page.getByRole("option", {name:"Shortcuts"})).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(jump).toBeFocused();
  await jump.click();
  await page.getByRole("option", {name:"Shortcuts"}).click();
  await expect(page.locator("#reader-shortcuts-title")).toBeFocused();
  await dialog.locator("#reader-download-ahead").click();
  await expect(dialog.locator("#storage-ahead")).toBeFocused();
  await expect(page.locator(".yomi-settings")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(prefs).toBeFocused();
  await expect(page.getByRole("button", {name:"Next collection"})).toBeVisible();
  await expect(page.getByRole("button", {name:"Previous collection"})).toBeVisible();
});

test("chapter find is independent of filters and preserves query on escape", async ({page}) => {
  await demo(page);
  await page.setViewportSize({width:360,height:780});
  await page.goto("/manga/10002");
  const find = page.locator(".room-chapter-find");
  await find.click();
  const field = page.locator(".yomi-chapter-filter-row input");
  await expect(field).toBeFocused();
  await expect(page.getByLabel("Filter scanlator")).toHaveCount(0);
  await field.fill("Journey");
  await field.press("Escape");
  await expect(find).toBeFocused();
  await expect(page.getByText("Journey",{exact:true})).toBeVisible();
  await page.getByRole("button", {name:"Chapter search and filters"}).click();
  await expect(field).toHaveValue("Journey");
  await page.getByText("Additional conditions", {exact:true}).click();
  await expect(page.getByRole("combobox", {name:"Bookmarked condition"})).toBeVisible();
});

test("reading availability follows a real browser save into Continue and Downloads", async ({page}, info) => {
  await demo(page);
  await page.goto("/manga/10002");
  const button = page.getByRole("button", {name:"Saved in this browser", exact:true});
  await expect(page.getByRole("button", {name:/^Save Chapter 1/}).first()).toBeVisible();
  await expect(button).toHaveCount(0);
  await page.getByRole("button", {name:"Save Chapter 1: The Journey Begins for offline reading"}).click();
  await expect(button).toBeVisible({timeout:15000});
  await button.click();
  const dialog = page.getByRole("dialog", {name:"Reading availability"});
  await expect(dialog).toContainText("Saved here");
  await dialog.locator("summary").click();
  await expect(dialog.locator("li")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await page.goto("/library");
  await expect(button).toBeVisible();
  await button.click();
  await page.screenshot({path:info.outputPath("availability.jpg")});
  await dialog.getByRole("link",{name:"Downloads"}).click();
  await expect(page.locator(".saved-chapter").first()).toBeVisible();
});

test("Updates combines quick filters and confirms only the listed releases", async ({page}) => {
  await demo(page);
  await page.setViewportSize({width:1024,height:768});
  await page.goto("/updates");
  const button = (name: string) => page.getByRole("button", {name, exact:true});
  const unseen = page.getByRole("switch", {name:"Unseen only"});
  await expect(button("Mark 2 as seen")).toBeEnabled();
  await button("Unread").press("Space");
  await button("Bookmarked").press("Enter");
  for (const name of ["Unread", "Bookmarked"]) {
    await expect(button(name)).toHaveAttribute("aria-pressed", "true");
    await expect(button(name)).toHaveCSS("background-size", "100% 2px");
  }
  await button("All").click();
  const search = page.getByRole("searchbox", {name:"Search titles"});
  await search.fill("Paper Garden");
  await button("Mark 1 as seen").click();
  await expect(button("Marked as seen")).toBeDisabled();
  await expect(page.getByRole("article")).toContainText("1 unread");
  await search.clear();
  await unseen.press("Space");
  await expect(unseen).toBeChecked();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Moonlit Courier");
  await unseen.press("Space");
  await button("Mark 1 as seen").click();
  await expect(button("All caught up")).toBeDisabled();
  await expect(button("Mark as seen")).toBeDisabled();
  await expect(page.getByRole("article")).toHaveCount(2);
});

for (const width of [320,390,768,1360]) {
  test(`grouped arrivals at ${width}px keep chapter counts and direct actions`, async ({page}) => {
    await demo(page);
    await page.setViewportSize({width,height:844});
    await page.goto("/updates");
    const group = page.locator(".yomi-update-book").first();
    await expect(group.locator(".yomi-update-count")).toContainText("unread");
    await expect(group.locator(".yomi-update-book-actions a")).toBeInViewport({ratio:0.95});
    const toggle = group.locator("button[aria-expanded]").first();
    await toggle.click();
    await expect(group.locator(".yomi-update-chapter").first()).toBeVisible();
    await page.getByRole("button",{name:/^Release filters/}).click();
    await expect(page.getByLabel("Update date",{exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
    if (width===390) {
      const report=await new AxeBuilder({page}).withRules(["color-contrast","button-name","label"]).analyze();
      expect(report.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])).toEqual([]);
    }
  });
}

for (const reduced of [false,true]) {
  test(`the book cover respects motion preference ${reduced}`,async ({page})=>{
    await page.setViewportSize({width: 1440, height: 1000});
    await demo(page,reduced);
    await page.emulateMedia({reducedMotion:"no-preference"});
    await page.addInitScript(()=>{
      const animate = Element.prototype.animate;
      Element.prototype.animate = function(...args){
        if (this.matches(".yomi-manga-cover, .yomi-book-cover")) this.setAttribute("data-animated-in-test","true");
        return animate.apply(this,args);
      };
    });
    await page.goto("/library");
    const link = page.locator('a.yomi-book[data-book-link="10002"]');
    await expect(link).toBeVisible();
    await expect.poll(()=>link.locator("img").evaluate((el:HTMLImageElement)=>el.naturalWidth)).toBeGreaterThan(0);
    await link.click();
    await expect(page.locator(".yomi-manga-cover")).toBeVisible();
    await expect.poll(()=>page.locator(".yomi-manga-cover img").evaluate((el:HTMLImageElement)=>el.naturalWidth)).toBeGreaterThan(0);
    await page.locator(".yomi-book-back").click();
    await expect(link).toBeFocused();
    if (reduced) await expect(link.locator("[data-animated-in-test]")).toHaveCount(0);
    else await expect(link.locator("[data-animated-in-test]")).toHaveCount(1);
  });
}

test("the turning page clips only the artwork and keeps the chapter toolbar aligned", async ({page}) => {
  await demo(page, true);
  await page.goto("/manga/10002");
  const banner = page.locator(".folio-banner");
  await expect(page.locator(".folio-art")).toBeVisible();
  await expect(page.locator(".yomi-chapter-toolbar-heading h3")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1024, 1360, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    const layout = await banner.evaluate(el => {
      const bounds = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const center = (rect: DOMRect) => rect.y + rect.height / 2;
      return {
        edge: getComputedStyle(el, "::before").clipPath,
        artwork: getComputedStyle(el.querySelector(".folio-art")!).clipPath,
        controls: getComputedStyle(el).clipPath,
        border: getComputedStyle(el).borderBottomWidth,
        inset: bounds(".yomi-manga-cover").left - bounds(".yomi-book-overview").left,
        offset: center(bounds(".yomi-book-synopsis h2")) - center(bounds(".yomi-chapter-toolbar-heading h3")),
      };
    });
    expect(layout.edge).toMatch(/^ellipse/);
    expect(layout.artwork).toBe(layout.edge);
    expect(layout.controls).toBe("none");
    expect(layout.border).toBe("0px");
    expect(Math.abs(layout.inset)).toBeLessThan(1);
    expect(Math.abs(layout.offset)).toBeLessThan(1);
    const more = page.getByRole("button", { name: "More book actions" });
    await more.press("Enter");
    await page.getByRole("button", { name: "Copy title" }).click({ trial: true });
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
  }
});


test("Web Settings keeps all four illustrated landscapes when changing palettes", async ({ page }) => {
  await demo(page);
  await page.goto("/settings/appearance");
  const settings = page.getByRole("dialog", {name: "Settings", exact:true});
  await expect(settings.locator(".yomi-palette-card svg.prefs-landscape")).toHaveCount(4);
  await expect(settings.locator(".yomi-palette-card img")).toHaveCount(0);
  for (const name of ["Sakura", "Moonstone", "Forest", "Ink & Ember"]) {
    const entry = settings.getByRole("button", {name, exact:true});
    await entry.click();
    await expect(entry).toHaveAttribute("aria-pressed", "true");
    await expect(settings.locator(".prefs-scene h2")).toHaveText(name);
    await expect(settings.locator(".yomi-palette-card[aria-pressed=true]")).toHaveCount(1);
  }
});

test("activating a title stages a one-use search without putting it in the URL", async ({ page }) => {
  await demo(page);
  await page.goto("/manga/10002");
  const title = page.locator("#book-title button");
  const text = await title.innerText();
  await title.click();
  const query = page.getByRole("textbox", {name:"Search manga title globally"});
  await expect(query).toHaveValue(text);
  await expect(query).toBeFocused();
  await expect(page).toHaveURL(/\/browse\/search$/);
  await page.reload();
  await expect(query).toHaveValue("");
  await page.goBack();
  await title.press("Enter");
  await expect(query).toHaveValue(text);
});

test("holding a title copies once and a cancelled drag never opens search", async ({ page }) => {
  await demo(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async (value: string) => sessionStorage.setItem("copies", (sessionStorage.getItem("copies") ?? "") + value)
    }});
  });
  await page.goto("/manga/10002");
  const title = page.locator("#book-title button");
  const text = await title.innerText();
  await title.hover();
  await page.mouse.down();
  await expect(page.getByText("Title copied", {exact:true})).toBeVisible();
  await page.mouse.up();
  await expect(page).toHaveURL(/\/manga\/10002$/);
  const rect = (await title.boundingBox())!;
  await page.mouse.move(rect.x + 3, rect.y + 10);
  await page.mouse.down();
  await page.mouse.move(rect.x + 30, rect.y + 10);
  await page.mouse.up();
  await expect(page).toHaveURL(/\/manga\/10002$/);
  await page.getByRole("button", { name: "More book actions" }).click();
  await page.getByRole("button", { name: "Copy title" }).click();
  expect(await page.evaluate(() => sessionStorage.getItem("copies"))).toBe(text.repeat(2));
});

test("touch hold copies and releasing does not search, the next tap still works", async ({page, browserName}) => {
  test.skip(browserName !== "chromium", "Touch hold uses Chromium's touch input protocol.");
  await demo(page);
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async (value: string) => sessionStorage.setItem("copied", value)
    }});
  });
  await page.goto("/manga/10002");
  const heading = page.locator("#book-title button");
  const title = await heading.innerText();
  await page.evaluate(() => document.fonts.ready);
  const rect = (await heading.boundingBox())!;
  const point = { x: Math.round(rect.x + rect.width/2), y: Math.round(rect.y + rect.height/2) };
  const input = await page.context().newCDPSession(page);
  await input.send("Emulation.setTouchEmulationEnabled", { enabled:true });
  await input.send("Input.dispatchTouchEvent", {type:"touchStart", touchPoints:[point]});
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("copied"))).toBe(title);
  await input.send("Input.dispatchTouchEvent", {type:"touchEnd", touchPoints:[]});
  await expect(page).toHaveURL(/\/manga\/10002$/);
  await input.send("Input.dispatchTouchEvent", {type:"touchStart", touchPoints:[point]});
  await input.send("Input.dispatchTouchEvent", {type:"touchEnd", touchPoints:[]});
  await expect(page.getByRole("textbox", {name:"Search manga title globally"})).toHaveValue(title);
});

test("partial chapter progress is distinct from a confirmed browser copy", async ({page}, info) => {
  await demo(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/demo/paper-garden-page.webp", async route => {
    if (route.request().resourceType() === "fetch") await held;
    await route.continue();
  });
  await page.goto("/manga/10001");
  const cancel = page.getByRole("button", {name:/^Cancel download of Chapter 1/});
  const saved = page.getByRole("button", {name:"Saved in this browser", exact:true});
  try {
    await page.getByRole("button", {name:"Save Chapter 1: The Journey Begins for offline reading"}).click();
    await cancel.hover();
    await expect(page.getByRole("tooltip")).toContainText("Cancel download");
    await expect(cancel).toHaveAccessibleDescription("1 / 2");
    await expect(cancel.locator("circle")).toHaveAttribute("stroke-dasharray", "0.5 1");
    await expect(saved).toHaveCount(0);
    await page.screenshot({path:info.outputPath("partial.jpg")});
  } finally {
    release();
  }
  await expect(saved).toBeVisible();
  await expect(cancel).toHaveCount(0);
});

test("cover motion stops on input without moving focus or changing the destination", async ({page}) => {
  await demo(page);
  await page.emulateMedia({ reducedMotion:"no-preference" });
  await page.setViewportSize({width:1440,height:1000});
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function(...args) {
      const playback = animate.apply(this, args);
      if (this.matches(".yomi-manga-cover")) {
        playback.pause();
        this.setAttribute("data-cover-motion", "started");
        playback.addEventListener("cancel", () => this.setAttribute("data-cover-motion", "stopped"));
      }
      return playback;
    };
  });
  await page.goto("/library");
  const book = page.locator('a[data-book-link="10002"].yomi-book');
  await expect.poll(()=>book.locator("img").evaluate((el:HTMLImageElement)=>el.naturalWidth)).toBeGreaterThan(0);
  // A deliberately slow navigation skips the animation in production. Keep
  // the frame clock inside the fast transition while the actual route loads.
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 2000));
  await book.press("Enter");
  const cover = page.locator(".yomi-manga-cover");
  await expect.poll(async () => {
    await page.clock.runFor(32);
    return cover.evaluateAll(nodes => nodes[0]?.getAttribute("data-cover-motion"));
  }, { timeout: 12000 }).toBe("started");
  await page.keyboard.press("Tab");
  await expect(cover).toHaveAttribute("data-cover-motion", "stopped");
  await expect(page).toHaveURL(/\/manga\/10002$/);
  await expect(page.locator("body")).not.toBeFocused();
});

for (const preference of ["system", "app", "neither"]) {
  test(`Web press and menu feedback respects ${preference} motion preference`, async ({page}) => {
    await page.setViewportSize({width:1366,height:860});
    await demo(page, preference === "app");
    await page.emulateMedia({reducedMotion:preference === "system" ? "reduce" : "no-preference"});
    await page.goto("/library");
    const filter = page.getByRole("button",{name:"Filters",exact:true});
    await filter.hover();
    await page.mouse.down();
    if (preference === "neither") {
      await expect(filter).toHaveCSS("scale", "0.975");
    } else {
      await expect(filter).toHaveCSS("scale", "none");
    }
    await page.mouse.up();
    await expect(filter).toHaveCSS("scale", "none");
    const panel = page.getByRole("region",{name:"Filters",exact:true});
    await expect(panel).toBeVisible();
    // Press feedback belongs to the trigger. The open panel has stable hit
    // areas even when motion is enabled or a previous action was interrupted.
    await expect(panel).toHaveCSS("animation-name", "none");
    await expect(panel).toHaveCSS("translate", "none");
    await expect(panel).toHaveCSS("opacity", "1");
    await page.keyboard.press("Escape");
    await expect(filter).toBeFocused();
    await expect(panel).toBeHidden();
  });
}

test("Settings is centered on direct links, refresh and normal entry at PC and tablet widths", async ({page}) => {
  await demo(page);
  for (const width of [1536, 1024, 820]) {
    await page.setViewportSize({width,height:864});
    await page.goto("/library");
    await expect(page.getByRole("heading", {name:"Library",exact:true})).toBeVisible();
    const dialog = page.getByRole("dialog", {name:"Settings", exact:true});
    const check = async () => {
      await expect(dialog).toHaveCount(1);
      await expect.poll(()=>dialog.evaluate(el=>{
        // A classic scrollbar reserves its gutter outside the fixed backdrop.
        const rect = el.getBoundingClientRect();
        const frame = el.parentElement!.getBoundingClientRect();
        return Math.max(Math.abs(rect.left+rect.right-frame.left-frame.right),
          Math.abs(rect.top+rect.bottom-frame.top-frame.bottom));
      })).toBeLessThan(2);
      await expect(dialog).toBeInViewport({ratio:0.99});
      expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    };
    if (width > 1024) {
      await page.getByRole("link",{name:"Settings",exact:true}).click();
      await check();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
    await page.goto("/settings/reader");
    await check();
    await page.reload();
    await check();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/library$/);
  }
});

test("Windows contrast mode distinguishes current section, focus and switch state", async ({page}) => {
  await demo(page);
  await page.emulateMedia({forcedColors:"active", reducedMotion:"reduce"});
  await page.goto("/settings/reader");
  const dialog=page.getByRole("dialog", {name:"Settings",exact:true});
  const active=dialog.getByRole("button", {name:"Reader", exact:true});
  const control=dialog.locator("#reader-infinite-reading");
  await expect(active).toHaveAttribute("aria-current","page");
  await expect(active).toHaveCSS("outline-style","solid");
  await control.focus();
  await expect(control).toHaveCSS("outline-style","dashed");
  expect(await control.evaluate(node=>getComputedStyle(node).appearance)).not.toBe("none");
  const before=await control.isChecked();
  await control.press("Space");
  expect(await control.isChecked()).toBe(!before);
  await control.press("Space");
  expect(await control.isChecked()).toBe(before);
});

test("the chapter-start hint stays out of the artwork until backward input", async ({page}) => {
  await page.setViewportSize({width:1360,height:860});
  await demo(page);
  await page.goto("/reader/20002");
  const surface=page.getByRole("region",{name:"Reading surface",exact:true});
  const pageOne=surface.getByRole("img",{name:"Page 1",exact:true}).first();
  await expect(pageOne).toBeInViewport();
  await expect(surface).toHaveAttribute("aria-busy","false");
  const start=page.locator(".yomi-reader-start");
  await expect(start).toBeHidden();
  await page.mouse.move(560,410);
  await page.mouse.wheel(0,-800);
  await expect(start).toBeInViewport();
  await expect(start).toContainText("There’s no previous chapter.");
  await expect(pageOne).toBeInViewport();
  await page.mouse.wheel(0,330);
  await expect(start).toBeHidden();
  await expect(page).toHaveURL(/\/reader\/20002$/);
});

test("the privacy curtain covers the reading availability dialog and its title", async ({page}) => {
  await demo(page);
  await page.goto("/settings/privacy");
  await page.getByRole("checkbox", { name: "Hide books when you switch away" }).check();
  await page.goto("/manga/10002");
  await page.getByRole("button", { name: "Save Chapter 1: The Journey Begins for offline reading" }).click();
  const button = page.getByRole("button", {name: "Saved in this browser", exact: true});
  await button.click();
  const copy = page.locator("dialog.room-inventory");
  await expect(copy).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(page.locator(".yomi-privacy-curtain")).toBeVisible();
  await expect(copy).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".yomi-privacy-curtain")).toBeHidden();
  await expect(copy).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
});

test("Activity opens over the library and reader without losing keyboard focus",async ({page})=>{
  await demo(page);
  for(const route of ["/library","/reader/20002"]){
    await page.goto(route);
    const trigger=page.getByRole("button",{name:"Activity",exact:true});
    await trigger.press("Enter");
    const panel=page.getByRole("dialog",{name:"Activity",exact:true});
    await expect(panel).toBeVisible();
    await expect(panel.getByText("No active jobs")).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
});

// Intercept the actual fetch even after visiting Storage. The offline shell
// would otherwise serve both demo pages before the delayed response.
test.describe("browser recovery", () => {
  test.use({serviceWorkers:"block"});
  for (const desktop of [false,true]) test("opt-in cancellation keeps a verified "+(desktop?"Desktop":"browser")+" page through reload and explicit retry",async({page},info)=>{
    if(desktop) await desktopPreview(page,1024,768,"light");
    else await demo(page);
    await page.goto("/downloads");
    await page.getByRole("button",{name:"Storage",exact:true}).click();
    const keep=page.getByRole("checkbox",{name:"Keep pages after cancelling"});
    await expect(keep).not.toBeChecked();
    await keep.check();
    await expect(keep).toBeEnabled();
    const duration=page.getByRole("combobox",{name:"Keep for"});
    const space=page.getByRole("combobox",{name:"Space per library"});
    await duration.focus();
    await duration.press("Enter");
    await expect(page.getByRole("option",{name:"24 h",exact:true})).toBeFocused();
    await page.keyboard.press("ArrowUp");
    const six=page.getByRole("option",{name:"6 h",exact:true});
    await expect(six).toBeFocused();
    await six.press("Enter");
    await expect(duration).toBeFocused();
    await space.click();
    await page.getByRole("option",{name:"25 MiB",exact:true}).click();
    await expect(page.getByText(/Retry within 6 hours.*25 MiB/)).toBeVisible();
    await page.reload();
    await page.getByRole("button",{name:"Storage",exact:true}).click();
    await expect(page.getByText(/Retry within 6 hours.*25 MiB/)).toBeVisible();
    if(desktop) await page.screenshot({path:info.outputPath("desktop-temporary-storage.png")});
    let hold=true, first=0;
    let release!:()=>void;
    const gate=new Promise<void>(r=>{release=r});
    await page.route(/demo\/paper-garden(?:-page)?\.webp$/,async route=>{
      if(route.request().resourceType()==="fetch"){
        if(route.request().url().endsWith("garden.webp")) first++;
        else if(hold) {await gate;return route.abort().catch(()=>undefined)}
      }
      return route.continue();
    });
    await page.goto("/manga/10001");
    const save=page.getByRole("button",{name:/^Save Chapter 1: The Journey Begins for offline reading/});
    const cancel=page.getByRole("button",{name:/^Cancel download of Chapter 1/});
    try {
      await save.click();
      await expect(cancel.locator("circle")).toHaveAttribute("stroke-dasharray","0.5 1");
      await page.getByRole("button",{name:"Activity",exact:true}).click();
      const panel=page.getByRole("dialog",{name:"Activity",exact:true});
      await expect(panel.locator('[data-motion="wave"]')).toBeVisible();
      await page.keyboard.press("Escape");
      await cancel.click();
      await expect(save).toBeVisible();
      await expect.poll(()=>page.evaluate(async()=>{
        const request=indexedDB.open("yomikura-offline");
        const db=await new Promise<IDBDatabase>(resolve=>{request.onsuccess=()=>resolve(request.result)});
        const records=db.transaction("download-jobs").objectStore("download-jobs").getAll();
        return new Promise<boolean>(resolve=>{records.onsuccess=()=>{db.close();resolve(!!records.result[0]?.cancelledUntil)}});
      })).toBe(true);
    } finally {hold=false;release()}
    await page.reload();
    await expect(save).toBeVisible();
    await save.click();
    await expect(page.getByRole("button",{name:desktop?"Saved on this device":"Saved in this browser",exact:true})).toBeVisible();
    expect(first).toBe(1);
  });
});

test("reader zoom follows a remembered title and clears with its override",async({page})=>{
  await demo(page);
  await page.goto("/reader/20002");
  const zoom = page.getByRole("button",{name:"Reset reader zoom",exact:true});
  const layout = page.getByRole("button",{name:"Layout",exact:true});
  const remember = page.getByRole("button",{name:"Remember reader settings for this manga"});
  await layout.click();
  await remember.click();
  await layout.click();
  await page.getByRole("button",{name:"Zoom in",exact:true}).click();
  await expect(zoom).toHaveText("120%");
  await expect.poll(()=>page.evaluate(()=>Object.values(JSON.parse(localStorage.getItem("yomikura-settings")!).state.mangaSettingsOverrides)
    .some(entry=>(entry as {zoomScale?:number}).zoomScale===1.2))).toBe(true);
  await page.reload();
  await expect(zoom).toHaveText("120%");
  await page.goto("/reader/20001");
  await expect(zoom).toHaveText("100%");
  await page.goto("/reader/20002");
  await expect(zoom).toHaveText("120%");
  await layout.click();
  await remember.click();
  await page.reload();
  await expect(zoom).toHaveText("100%");
});

test("long settings keep a working directory in the header and aligned reader switches",async({page},info)=>{
  await demo(page,true);
  for(const width of [1024,1440]){
    await page.setViewportSize({width,height:width===1024?768:900});
    for(const [section,target] of [["reader","Shortcuts"],["library","System notifications"],["offline","Finished downloads"],["advanced","Developer and recovery tools"],["backup","Device recovery"],["privacy","Tracking preferences"]]){
      await page.goto("/settings/"+section);
      const jump=page.locator(".prefs-head").getByRole("combobox");
      await expect(jump).toBeVisible();
      if(section==="reader"){
        const diff=await page.locator(".reader-basics input").evaluateAll(nodes=>Math.abs(nodes[0].getBoundingClientRect().top-nodes[1].getBoundingClientRect().top));
        expect(diff).toBeLessThanOrEqual(1);
      }
      const container=page.locator(".yomi-settings-content");
      await container.evaluate(n=>{n.scrollTop=n.scrollHeight});
      await expect(jump).toBeInViewport();
      await jump.press("Enter");
      const item=page.getByRole("option",{name:target,exact:true});
      await expect(item).toBeVisible();
      await item.click();
      const heading=container.getByRole("heading",{name:section==="reader"?"Keyboard shortcuts":target,exact:true});
      await expect(heading).toBeFocused();
      await expect(heading).toBeInViewport();
      expect(await container.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
      if(section==="reader"||section==="library"||section==="offline")await page.screenshot({path:info.outputPath(section+"-"+width+".png")});
    }
  }
});
test("tablet history search and filters share a baseline and recovery options fit the workspace",async({page})=>{
  await demo(page,true);
  await page.setViewportSize({width:1024,height:768});
  await page.goto("/history");
  const tools=page.locator(".journal-tools");
  await expect(tools.getByRole("searchbox")).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  const centers=await tools.evaluate(el=>[...el.querySelectorAll(".journal-tabs button,.yomi-select-trigger,.yomi-search")].map(n=>{const r=n.getBoundingClientRect();return r.top+r.height/2}));
  expect(centers.length).toBeGreaterThan(4);
  expect(Math.max(...centers)-Math.min(...centers)).toBeLessThanOrEqual(2);
  await page.goto("/downloads");
  await page.getByRole("button",{name:"Storage",exact:true}).click();
  const keep=page.getByRole("checkbox",{name:"Keep pages after cancelling"});
  await expect(keep).toBeInViewport();
  await keep.check();
  await expect(page.getByRole("combobox",{name:"Space per library"})).toBeInViewport();
});

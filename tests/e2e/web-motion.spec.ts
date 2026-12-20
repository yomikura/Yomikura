import AxeBuilder from "@axe-core/playwright";
import {desktopPreview} from "./fixtures/desktopPreview";
import { expect, test, type Locator, type Page } from "@playwright/test";

async function enter(page: Page, preference: "app" | "system" | "normal") {
  await page.setViewportSize({ width: 1366, height: 860 });
  await page.emulateMedia({ reducedMotion: preference === "system" ? "reduce" : "no-preference" });
  await page.addInitScript((reducedMotion) => {
    localStorage.setItem("yomikura-settings", JSON.stringify({ version: 0, state: {
      mockMode: true, themeMode: "dark", reducedMotion, autoDownloadCount: 0,
    } }));
  }, preference === "app");
  await page.route("**/api/graphql", route => route.abort());
  await page.goto("/library");
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
}

// A press can move the glyph or the button. Never shrink both or move the hit target twice.
async function hold(page: Page, target: Locator, scale: string, glyph?: string) {
  await target.hover();
  await page.mouse.down();
  try {
    await expect(target).toHaveCSS("transform", "none");
    await expect(target).toHaveCSS("scale", scale);
    if (glyph) await expect(target.locator("svg").first()).toHaveCSS("scale", glyph);
  } finally {
    await page.mouse.move(1, 1);
    await page.mouse.up();
  }
  await expect(target).toHaveCSS("scale", "none");
  if (glyph) await expect(target.locator("svg").first()).toHaveCSS("scale", "none");
}

function marker(target: Locator) {
  return target.evaluate(el => getComputedStyle(el, "::before").animationName);
}

for (const preference of ["normal", "system", "app"] as const) {
  test(`Web navigation, tools, dialogs and reading controls respect ${preference} motion`, async ({ page }) => {
    await enter(page, preference);
    const reduced = preference !== "normal";
    const rail = page.getByRole("navigation", { name: "Primary navigation" });
    const updates = rail.getByRole("link", { name: "Updates", exact: true });
    const library = rail.getByRole("link", { name: "Library", exact: true });
    const filter = page.getByRole("button", { name: "Filters", exact: true });
    await hold(page, filter, reduced ? "none" : "0.975");
    await expect(filter).toHaveAttribute("aria-expanded", "false");
    if (reduced) await hold(page, updates, "none");
    await updates.click();
    await expect(updates).toHaveAttribute("aria-current", "page");
    await expect.poll(() => marker(updates)).toBe(reduced ? "none" : "room-settle");
    const icon = updates.locator("svg").first();
    await expect(icon).toHaveCSS("animation-name", reduced ? "none" : "yomi-nav-icon-enter");
    await expect(icon.locator("path").last()).toHaveCSS("animation-name", reduced ? "none" : "press-ink");
    await expect(icon.locator("path").nth(1)).toHaveCSS("animation-name", reduced ? "none" : "write-line");
    if (!reduced) {
      await expect(icon).toHaveCSS("animation-duration", "0.24s");
      await expect(library.locator("svg")).toHaveCSS("animation-duration", "0.16s");
    }
    await library.click();
    const quick = page.getByRole("button", { name: "Quick Open", exact: true });
    await hold(page, quick, "none", reduced ? "none" : "0.94");
    await quick.press("Enter");
    const commands = page.getByRole("dialog", { name: "Quick Open", exact: true });
    await expect(commands).toHaveCSS("animation-name", reduced ? "none" : "room-arrive");
    await page.keyboard.press("Escape");
    await expect(quick).toBeFocused();

    const settings = page.getByRole("link", { name: "Settings", exact: true });
    if (reduced) await hold(page, settings, "none");
    await settings.press("Enter");
    const window = page.getByRole("dialog", { name: "Settings", exact: true });
    const reader = window.getByRole("button", { name: "Reader", exact: true });
    await reader.click();
    await expect(reader).toHaveAttribute("aria-current", "page");
    await expect.poll(() => marker(reader)).toBe(reduced ? "none" : "room-settle");
    const toggle = window.locator("#reader-auto-delete");
    const before = await toggle.isChecked();
    await toggle.press("Space");
    await expect(toggle).toBeChecked({ checked: !before });
    const ms = await toggle.evaluate(el => parseFloat(getComputedStyle(el, "::before").transitionDuration) * 1000);
    if (reduced) expect(ms).toBeLessThan(1);
    else expect(ms).toBeCloseTo(195);
    await toggle.press("Space");
    await expect(toggle).toBeChecked({ checked: before });
    await page.keyboard.press("Escape");
    await expect(settings).toBeFocused();

    await page.goto("/reader/20002");
    const back = page.locator(".yomi-reader-back");
    await hold(page, back, "none", reduced ? "none" : "0.94");
    await expect(page).toHaveURL(/\/reader\/20002/);
  });
}

test("switching destinations quickly keeps one marker and respects a live motion change", async ({ page }) => {
  await enter(page, "normal");
  const rail = page.getByRole("navigation", { name: "Primary navigation" });
  const updates = rail.getByRole("link", { name: "Updates", exact: true });
  const history = rail.getByRole("link", { name: "History", exact: true });
  await updates.press("Enter");
  await history.press("Enter");
  await expect(rail.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(history).toHaveAttribute("aria-current", "page");
  await expect.poll(() => marker(updates)).toBe("none");
  const gear = page.getByRole("link", { name: "Settings", exact: true });
  await gear.hover();
  await expect(gear.locator("svg path")).toHaveCSS("rotate", "45deg");
  await expect(gear.locator("svg circle")).toHaveCSS("rotate", "none");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(gear.locator("svg path")).toHaveCSS("rotate", "none");
  await expect.poll(() => marker(history)).toBe("none");
  await expect(history).toHaveAttribute("aria-current", "page");
  await expect(history.locator("svg")).toHaveCSS("animation-name", "none");
});

test("compact Web navigation and More respond without losing the current destination", async ({ page }) => {
  await enter(page, "normal");
  await page.setViewportSize({ width: 820, height: 1040 });
  const nav = page.getByRole("navigation", { name: "Mobile navigation", exact: true });
  const more = nav.getByRole("button", { name: "More", exact: true });
  const menu = page.getByRole("dialog", { name: "More destinations" });
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    await page.emulateMedia({ reducedMotion });
    const reduced = reducedMotion === "reduce";
    await hold(page, more, "none", reduced ? "none" : "0.94");
    await more.click();
    await expect(menu).toHaveCSS("animation-name", reduced ? "none" : "destinations-enter");
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
    await expect(nav.getByRole("link", { name: "Library", exact: true })).toHaveAttribute("aria-current", "page");
  }
});

test("Settings keeps icons centered, the focused arrow clear and headings aligned with the content", async ({ page }) => {
  await enter(page, "app");
  await page.goto("/settings/statistics");
  const heading = page.locator(".prefs-head");
  await expect(heading).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1440, 1280, 1024, 855, 820, 768, 624]) {
    await page.setViewportSize({ width, height: width === 624 ? 556 : 768 });
    const compact = width <= 768;
    const buttons = heading.locator("button:visible");
    await expect(buttons).toHaveCount(compact ? 3 : 1);
    await buttons.first().focus();
    const errors = await heading.evaluate(header => {
      const title = header.querySelector("h2")!.getBoundingClientRect();
      const content = document.querySelector(".yomi-settings-content")!;
      const left = content.getBoundingClientRect().left + parseFloat(getComputedStyle(content).paddingLeft);
      const controls = [...header.querySelectorAll("button")].filter(button => button.offsetWidth);
      const first = controls[0];
      const rect = first.getBoundingClientRect();
      const style = getComputedStyle(first);
      const issues: string[] = [];
      const split = controls.length === 1;
      if (Math.abs(left - (split ? title.left : rect.left)) > 1) issues.push("content inset");
      if (Math.abs(title.top + title.height / 2 - rect.top - rect.height / 2) > 1) issues.push("vertical alignment");
      if (split) {
        const side = document.querySelector(".prefs-side header")!.getBoundingClientRect();
        if (Math.abs(side.top + side.height / 2 - title.top - title.height / 2) > 1) issues.push("sidebar heading");
      } else if (title.left - rect.right - parseFloat(style.outlineWidth) - parseFloat(style.outlineOffset) < 8) {
        issues.push("focus clearance");
      }
      for (const control of controls) {
        const a = control.getBoundingClientRect();
        const b = control.querySelector("svg")!.getBoundingClientRect();
        if (Math.abs(a.x + a.width / 2 - b.x - b.width / 2) > 0.5 ||
            Math.abs(a.y + a.height / 2 - b.y - b.height / 2) > 0.5) issues.push(control.ariaLabel ?? "icon");
      }
      if (header.scrollWidth > header.clientWidth) issues.push("overflow");
      return issues;
    });
    expect(errors, `Settings at ${width}px`).toEqual([]);
  }
});

test("Discover tools share a content edge with the results below them", async ({ page }) => {
  await enter(page, "app");
  for (const path of ["/browse/search", "/browse/mock-source", "/extensions", "/extensions/repos"]) {
    await page.goto(path);
    const catalog = page.locator(".room-catalog");
    await expect(catalog.locator("h1")).toBeVisible();
    for (const width of [1440, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      const offsets = await catalog.evaluate(element => {
        const [header, results] = element.children;
        const edge = (el: Element) => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft);
        return [...header.children].filter(item => item.getClientRects().length).map(item => Math.abs(edge(item) - edge(results)));
      });
      expect(offsets.length).toBeGreaterThan(0);
      expect(Math.max(...offsets), path).toBeLessThan(1);
    }
  }
});

test("backup file pickers show keyboard focus on their visible labels", async ({ page }) => {
  await enter(page, "app");
  await page.goto("/settings/backup");
  for (const name of ["Open recovery file", "Import device notes"]) {
    const picker = page.getByLabel(name, { exact: true });
    await expect(picker).toBeEnabled();
    await picker.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(picker).toBeFocused();
    const label = picker.locator("..");
    await expect(label).toBeInViewport({ ratio: 0.98 });
    await expect(label).toHaveCSS("outline-style", "solid");
  }
});

test("shared controls preserve native behavior and distinguish choices from switches", async ({ page }) => {
  await enter(page, "normal");
  await page.goto("/settings/appearance");
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  const contrast = settings.locator("#appearance-high-contrast");
  await expect(contrast).toHaveCSS("appearance", "none");
  await expect(contrast).toHaveCSS("width", "17px");
  await contrast.press("Space");
  await expect(contrast).toBeChecked();
  await expect(contrast).toBeFocused();
  await expect.poll(() => contrast.evaluate(el => getComputedStyle(el, "::before").opacity)).toBe("1");
  await contrast.press("Space");
  await expect(contrast).not.toBeChecked();
  const language = settings.getByRole("combobox", { name: "Language", exact: true });
  // The open listbox hides its trigger from the accessibility tree.
  const trigger = await language.getAttribute("id");
  const chevron = page.locator(`[id="${trigger}"] .yomi-select-chevron`);
  await language.press("Enter");
  await expect(page.getByRole("listbox", { name: "Language" })).toBeVisible();
  await expect(chevron).toHaveCSS("transform", "matrix(-1, 0, 0, -1, 0, 0)");
  await page.keyboard.press("Escape");
  await expect(language).toBeFocused();
  await expect(chevron).toHaveCSS("transform", "none");
  await page.emulateMedia({ forcedColors: "active" });
  await expect(contrast).not.toHaveCSS("appearance", "none");
  await expect(page.locator(".yomi-settings-content")).toHaveCSS("scrollbar-color", "auto");
});

test("preference switch thumbs stay inside the track before and after a keyboard toggle", async ({ page }) => {
  await enter(page, "normal");
  await page.goto("/settings/reader");
  const toggle = page.locator("#reader-auto-delete");
  await expect(toggle).toBeVisible();
  const inset = () => toggle.evaluate(el => {
    const track = getComputedStyle(el);
    const thumb = getComputedStyle(el, "::before");
    const width = el.clientWidth - parseFloat(thumb.width);
    const offset = thumb.translate === "none" ? 0 : parseFloat(thumb.translate);
    const left = (track.justifyItems === "center" ? width / 2 : parseFloat(track.paddingLeft)) + offset;
    return [left, width - left];
  });
  const initial = await toggle.isChecked();
  for (const checked of [initial, !initial]) {
    await expect.poll(inset).toEqual(checked ? [17, 3] : [3, 17]);
    await toggle.press("Space");
    await expect(toggle).toBeFocused();
  }
  await expect(toggle).toBeChecked({ checked: initial });
});

for (const [width,height,themeMode] of [[1440,900,"dark"],[1024,768,"light"]] as const) {
  test("Desktop reader settings and History align at "+width+"px with simulated IPC",async({page},info)=>{
    await desktopPreview(page,width,height,themeMode);
    await page.goto("/settings/reader");
    await expect(page.locator(".prefs-platform")).toContainText("Desktop");
    const first=page.locator("#reader-infinite-reading");
    const second=page.locator("#reader-auto-delete");
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();
    await page.evaluate(()=>document.fonts.ready);
    const inset=await page.evaluate(()=>{
      const title=document.querySelector(".prefs-head h2")!.getBoundingClientRect();
      const panel=document.querySelector('[aria-labelledby="reader-preferences-title"]')!.getBoundingClientRect();
      return Math.abs(title.left-panel.left);
    });
    expect(inset).toBeLessThanOrEqual(1);
    for(const field of [first,second]){
      await expect(field).toHaveCSS("width","38px");
      await expect(field).toHaveCSS("height","24px");
      const initial=await field.isChecked();
      await field.press("Space");
      await expect(field).toBeChecked({checked:!initial});
      await expect(field).toBeFocused();
      await field.press("Space");
      await expect(field).toBeChecked({checked:initial});
    }
    await page.screenshot({path:info.outputPath("desktop-reader.png")});
    await page.getByRole("combobox",{name:"Jump to reader preferences"}).click();
    await page.getByRole("option",{name:"Shortcuts",exact:true}).click();
    await expect(page.locator("#reader-shortcuts-title")).toBeFocused();
    await page.emulateMedia({forcedColors:"active"});
    await expect(second).not.toHaveCSS("appearance","none");
    await page.emulateMedia({forcedColors:"none"});
    await page.goto("/history");
    const header=page.locator(".yomi-history .yomi-page-header");
    await expect(header).toBeVisible();
    const refresh=await header.locator(".yomi-icon-button").boundingBox();
    const link=await header.getByRole("link").boundingBox();
    expect(link!.x-refresh!.x-refresh!.width).toBeLessThan(40);
    await page.screenshot({path:info.outputPath("desktop-history.png")});
  });
}


for (const mode of ["normal", "system", "app"] as const) {
  test("switch pressure and reversal keep the target steady with "+mode+" motion", async ({page}) => {
    await enter(page, mode);
    const rail = page.locator(".yomi-incognito-switch:visible").first();
    await expect(rail).toBeVisible();
    const thumb = (el: Locator) => el.evaluate(n => getComputedStyle(n,"::before").scale);
    const press = async (button: Locator, track: Locator) => {
      await button.hover();
      const box = await button.boundingBox();
      await page.mouse.down();
      try {
        await expect.poll(()=>thumb(track)).toBe(mode==="normal"?"1.12 1.08":"none");
        expect(await button.boundingBox()).toEqual(box);
      } finally {
        await page.mouse.move(1,1);
        await page.mouse.up();
      }
    };
    await press(rail,rail.locator(".yomi-incognito-track"));
    await page.goto("/settings/reader");
    const toggle=page.locator("#reader-auto-delete");
    await press(toggle,toggle);
    const initial=await toggle.isChecked();
    await toggle.press("Space");
    await expect(toggle).toBeChecked({checked:!initial});
    await toggle.press("Space");
    await expect(toggle).toBeFocused();
    await expect(toggle).toBeChecked({checked:initial});
    await expect.poll(()=>thumb(toggle)).toBe(initial || mode!=="normal"?"none":"0.82");
    await page.goto("/settings/advanced");
    const demo=page.getByRole("switch",{name:"Demo Sandbox Mode"});
    await expect(demo).toHaveCSS("width","44px");
    await press(demo,demo.locator(".yomi-incognito-track"));
    await expect(demo).toHaveAttribute("aria-checked","true");
  });
}

for (const [width,height,theme] of [[1440,900,"dark"],[1024,768,"light"]] as const) {
  test("Desktop reading room interactions at "+width+"px with simulated IPC", async({page},info)=>{
    await desktopPreview(page,width,height,theme);
    const capture=async(name:string)=>{
      await page.evaluate(()=>document.fonts.ready);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThan(2);
      await page.screenshot({path:info.outputPath("desktop-"+name+".png"), animations:"disabled"});
    };
    await page.goto("/settings/statistics");
    await expect(page.locator(".prefs-platform")).toContainText("Desktop");
    await expect(page.locator(".reading-ring")).toHaveAccessibleName(/of chapters read/);
    const settings=page.getByRole("dialog",{name:"Settings",exact:true});
    await expect(settings).toBeVisible();
    const backdrop=page.locator(".yomi-settings-backdrop");
    await expect(backdrop).toHaveCSS("width", width+"px");
    const rect=await settings.boundingBox();
    expect(Math.abs(rect!.x + rect!.width/2 - width/2)).toBeLessThan(2);
    await capture("stats");
    await page.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);
    await expect(page).toHaveURL(/\/library$/);
    const tools=page.locator(".room-utilities");
    const quick=tools.getByRole("button",{name:"Quick Open"});
    await expect(quick).toBeVisible();
    await quick.click();
    await expect(page.getByRole("dialog",{name:"Quick Open"})).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(quick).toBeFocused();
    await page.goto("/updates");
    const tabs=page.locator(".feed-tabs button");
    await expect(tabs).toHaveCount(4);
    const filter=page.locator(".feed-filters");
    await filter.press("Enter");
    await expect(page.locator(".room-release-panel")).toBeVisible();
    await filter.press("Enter");
    await expect(filter).toHaveAttribute("aria-expanded","false");
    const unseen=page.locator(".feed-toggle input");
    const before=await unseen.isChecked();
    await unseen.press("Space");
    await expect(unseen).toBeChecked({checked:!before});
    await unseen.press("Space");
    await capture("updates");
    await page.goto("/manga/10002");
    const find=page.locator(".room-chapter-find");
    await find.press("Enter");
    const search=page.locator(".yomi-chapter-filter-row input");
    await expect(search).toBeFocused();
    await search.fill("Journey");
    await search.press("Escape");
    await expect(find).toBeFocused();
    await expect(page.getByText("Journey",{exact:true})).toBeVisible();
    await capture("book");
    await page.getByRole("button",{name:"More book actions"}).click();
    await expect(page.getByRole("button",{name:"Copy title"})).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/library");
    const activity=page.getByRole("button",{name:"Activity",exact:true});
    await activity.press("Enter");
    await expect(page.getByRole("dialog",{name:"Activity"})).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(activity).toBeFocused();
    await page.emulateMedia({reducedMotion:"no-preference"});
    const nav=page.getByRole("navigation",{name:"Primary navigation"});
    const updates=nav.getByRole("link",{name:"Updates",exact:true});
    await updates.click();
    await expect(updates).toHaveAttribute("aria-current","page");
    await expect.poll(()=>marker(updates)).toBe("room-settle");
    await page.emulateMedia({reducedMotion:"reduce"});
    await expect.poll(()=>marker(updates)).toBe("none");
  });
}

test("Desktop distinguishes local copies and preserves the compact reader ending",async({page},info)=>{
  await desktopPreview(page,1024,768,"light");
  await page.goto("/manga/10002");
  await page.getByRole("button",{name:"Save Chapter 1: The Journey Begins for offline reading"}).click();
  const saved=page.getByRole("button",{name:"Saved on this device",exact:true});
  await expect(saved).toBeVisible({timeout:15000});
  await saved.press("Enter");
  const panel=page.getByRole("dialog",{name:"Reading availability"});
  await expect(panel).toContainText("Saved here");
  await expect(panel).not.toContainText(/browser|site.s data/i);
  await panel.locator("summary").press("Enter");
  await expect(panel.locator("li")).toHaveCount(1);
  await page.screenshot({path:info.outputPath("desktop-availability.png")});
  await page.keyboard.press("Escape");
  await expect(saved).toBeFocused();
  await page.goto("/reader/20002");
  const ending=page.getByRole("region",{name:"Chapter end",exact:true});
  await expect(ending).toBeVisible();
  await expect(page.getByRole("region",{name:"Reading surface"})).toHaveAttribute("aria-busy","false");
  await page.mouse.move(470,350);
  await page.mouse.wheel(0,100000);
  await expect(ending).toBeInViewport({ratio:.99});
  const bounds=await ending.boundingBox();
  expect(bounds!.height).toBeLessThan(175);
  expect(bounds!.width).toBeLessThanOrEqual(448);
  const seek=page.locator(".yomi-reader-seek");
  await expect(seek).toBeVisible();
  expect(bounds!.y + bounds!.height).toBeLessThan((await seek.boundingBox())!.y);
  await page.screenshot({path:info.outputPath("desktop-ending.png")});
});

for (const desktop of [false,true]) test("chapter bookmarks stay visible and filterable on "+(desktop?"Desktop":"Web"),async({page},info)=>{
  if(desktop) await desktopPreview(page,1024,768,"light");
  else {
    await page.setViewportSize({width:1440,height:900});
    await page.route("**/api/graphql",route=>route.abort());
    await page.addInitScript(()=>localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true,themeMode:"dark"}})));
  }
  await page.goto("/reader/20002");
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const mark=button("Bookmark chapter");
  await expect(mark).toHaveAttribute("aria-pressed","false");
  await mark.press("Enter");
  await expect(mark).toHaveAttribute("aria-pressed","true");
  await button("Chapters").click();
  const panel=page.locator('[data-panel="chapters"]');
  const search=panel.getByRole("searchbox");
  const badge=panel.locator('.yomi-reader-chapter-option [aria-label="Bookmarked"]');
  await expect(badge).toBeVisible();
  await button("Bookmarked").press("Space");
  await expect(button("Bookmarked")).toHaveAttribute("aria-pressed","true");
  await search.fill("#1");
  await expect(badge).toBeVisible();
  await page.screenshot({path:info.outputPath("bookmarks.png"),animations:"disabled"});
  await search.fill("#11");
  await expect(panel.getByText("No chapters match these filters.")).toBeVisible();
  await button("Clear filters").press("Enter");
  await expect(search).toBeFocused();
  await expect(badge).toBeVisible();
  await page.keyboard.press("Escape");
  await mark.click();
  await expect(mark).toHaveAttribute("aria-pressed","false");
  await button("Chapters").click();
  await button("Bookmarked").click();
  await expect(panel.getByText("No chapters match these filters.")).toBeVisible();
  await expect(page).toHaveURL(/reader\/20002$/);
});

for (const palette of ["ember", "sakura", "forest", "moonstone"]) {
  for (const theme of ["light", "dark", "system-light", "system-dark"]) {
    test("More stays readable during entry · " + palette + " " + theme, async ({page}, info) => {
      await page.setViewportSize({ width: 820, height: 768 });
      const dark = theme.endsWith("dark");
      await page.emulateMedia({ colorScheme: dark ? "dark" : "light", reducedMotion: "no-preference" });
      await page.addInitScript(({palette, theme}) => {
        localStorage.setItem("yomikura-settings", JSON.stringify({version:0, state:{
          mockMode:true, colorPalette:palette, themeMode:theme.startsWith("system") ? "system" : theme,
        }}));
      }, {palette, theme});
      await page.goto("/library");
      const menu = page.locator("#compact-destinations");
      const more = page.getByRole("navigation", { name:"Mobile navigation" }).getByRole("button", {name:"More", exact:true});
      // Freeze the entrance before opening. A fast machine can otherwise
      // finish the animation before the contrast check gets its first frame.
      await page.addStyleTag({content:"#compact-destinations { animation-play-state: paused !important; }"});
      await more.press("Enter");
      await expect(menu).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("data-palette", palette);
      expect(await menu.evaluate(node => {
        const motion = node.getAnimations().find(a => a instanceof CSSAnimation);
        if (!motion || !motion.effect) throw Error("Missing menu animation");
        const duration = Number(motion.effect.getTiming().duration);
        return [0, .25, .75, 1, .5].map(fraction => {
          motion.currentTime = fraction * duration;
          return Number(getComputedStyle(node).opacity);
        });
      })).toEqual([1,1,1,1,1]);
      const result = await new AxeBuilder({page}).include("#compact-destinations").withRules(["color-contrast"]).analyze();
      expect(result.violations).toEqual([]);
      if (theme === "light" || theme === "dark") {
        await page.screenshot({path:info.outputPath("more-" + palette + "-" + theme + ".png")});
      }
      await page.keyboard.press("Escape");
      await expect(more).toBeFocused();
    });
  }
}

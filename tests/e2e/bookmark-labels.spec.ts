import {expect,test,type Page} from "@playwright/test";
import {desktopPreview} from "./fixtures/desktopPreview";

const panel=(page:Page)=>page.locator('[data-panel="chapters"]');
const button=(page:Page,name:string)=>page.getByRole("button",{name,exact:true});
const input=(page:Page)=>page.getByRole("textbox",{name:"Bookmark label"});
const add=(page:Page)=>panel(page).getByRole("button",{name:/Add label/});
async function begin(page:Page,desktop=false){
  if(desktop)await desktopPreview(page,1024,768,"light");
  else{
    await page.setViewportSize({width:1440,height:900});
    await page.addInitScript(()=>{
      if(!localStorage.getItem("yomikura-settings"))localStorage.setItem("yomikura-settings",JSON.stringify({version:0,state:{mockMode:true,themeMode:"dark"}}));
    });
  }
  await page.goto("/reader/20002");
  const mark=button(page,"Bookmark chapter");
  await expect(mark).toHaveAttribute("aria-pressed","false");
  await mark.press("Enter");
  await expect(mark).toHaveAttribute("aria-pressed","true");
  await button(page,"Chapters").click();
  await expect(add(page)).toBeVisible();
}

for(const desktop of [false,true])test("private labels can be found in the reader and Library on "+(desktop?"Desktop preview":"Web"),async({page},info)=>{
  await begin(page,desktop);
  const text="灯り · The last train";
  const outbound:string[]=[];
  page.on("request",request=>outbound.push(request.url()+" "+request.postData()));
  await add(page).press("Enter");
  const field=input(page);
  await expect(field).toBeFocused();
  await field.fill(text);
  await page.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(add(page)).toBeFocused();
  await add(page).click();
  await field.fill(text);
  await page.screenshot({path:info.outputPath("label-editor.png"),animations:"disabled"});
  await field.press("Enter");
  await expect(panel(page).getByText(text,{exact:true})).toBeVisible();
  await expect(button(page,"Bookmark chapter")).toHaveAttribute("aria-pressed","true");
  await page.reload();
  await button(page,"Chapters").click();
  await panel(page).getByRole("searchbox").fill("LAST T");
  await expect(panel(page).getByText(text,{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("label-picker.png"),animations:"disabled"});
  await page.goto("/library");
  await button(page,"Library actions").click();
  await button(page,"Bookmark labels").click();
  const index=page.getByRole("dialog",{name:"Bookmark labels"});
  await expect(index.getByRole("searchbox")).toBeFocused();
  await index.getByRole("searchbox").fill("灯り");
  await expect(index.getByText(text,{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("labels.png"),animations:"disabled"});
  await index.getByRole("link").click();
  await expect(page).toHaveURL(/manga\/10002$/);
  await page.goto("/reader/20002");
  await button(page,"Chapters").click();
  await panel(page).getByRole("button",{name:/Edit label/}).click();
  await expect(field).toHaveValue(text);
  await button(page,"Remove label").click();
  await expect(panel(page).getByText(text,{exact:true})).toHaveCount(0);
  await expect(button(page,"Bookmark chapter")).toHaveAttribute("aria-pressed","true");
  expect(outbound.some(value=>value.includes("last train")||value.includes("last%20train"))).toBe(false);
  expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,history.state]))).not.toContain("last train");
});

test("a failed label write leaves the draft available",async({page})=>{
  await begin(page);
  await add(page).click();
  const field=input(page);
  await field.fill("Keep this text");
  await page.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      if(this.name==="labels")throw new DOMException("No space","QuotaExceededError");
      return put.apply(this,args);
    };
  });
  await button(page,"Save label").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await expect(field).toHaveValue("Keep this text");
  await button(page,"Cancel").click();
  await expect(add(page)).toBeVisible();
});

test("private readers and library actions hide labels",async({page})=>{
  await begin(page);
  await add(page).click();
  await input(page).fill("Only visible normally");
  await button(page,"Save label").click();
  await expect(panel(page)).toContainText("Only visible normally");
  await page.goto("/library");
  await page.getByRole("switch",{name:"Incognito reading"}).click();
  await button(page,"Library actions").click();
  await expect(button(page,"Bookmark labels")).toHaveCount(0);
  await page.goto("/reader/20002");
  await button(page,"Chapters").click();
  await expect(panel(page).locator(".yomi-reader-chapter-option")).toBeVisible();
  await expect(panel(page)).not.toContainText("Only visible normally");
  await expect(panel(page).getByRole("button",{name:/Edit label|Add label/})).toHaveCount(0);
});

test("a second window cannot overwrite a label after an editor was opened",async({page,context})=>{
  await begin(page);
  await add(page).click();
  await input(page).fill("Before");
  await button(page,"Save label").click();
  await panel(page).getByRole("button",{name:/Edit label/}).click();
  await input(page).fill("Draft in first window");
  const second=await context.newPage();
  await second.goto("/library");
  await button(second,"Library actions").click();
  await button(second,"Bookmark labels").click();
  await second.getByRole("button",{name:/Edit label/}).click();
  await input(second).fill("Newer edit");
  await button(second,"Save label").click();
  await expect(second.getByText("Newer edit",{exact:true})).toBeVisible();
  await button(page,"Save label").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await expect(input(page)).toHaveValue("Draft in first window");
  await button(page,"Cancel").click();
  await expect(panel(page)).toContainText("Newer edit");
});

test("a removed book stays hidden until requested and its local label can be removed",async({page})=>{
  await begin(page);
  await add(page).click();
  await input(page).fill("Keep");
  await button(page,"Save label").click();
  await expect(panel(page)).toContainText("Keep");
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{
    const request=indexedDB.open("yomikura-chapter-labels");
    request.onsuccess=()=>{
      const db=request.result;
      const tx=db.transaction("labels","readwrite");
      const store=tx.objectStore("labels");
      const read=store.getAll();
      read.onsuccess=()=>{
        const [record]=read.result;
        store.put({...record,book:JSON.stringify([record.owner,2020,"Lost title"]),value:"Detached",revision:"detached"});
        const [id,,num,scanlator]=JSON.parse(record.key);
        store.put({...record,key:JSON.stringify([id,"ZZZ",num,scanlator]),name:"ZZZ",value:"Different edition",revision:"different"});
      };
      tx.oncomplete=()=>{db.close();resolve()};
      tx.onabort=()=>reject(tx.error);
    };
  }));
  await page.reload();
  await button(page,"Chapters").click();
  await expect(panel(page).getByText("Keep",{exact:true})).toBeVisible();
  await expect(panel(page)).not.toContainText("Different edition");
  await page.goto("/library");
  await button(page,"Library actions").click();
  await button(page,"Bookmark labels").click();
  const index=page.getByRole("dialog",{name:"Bookmark labels"});
  await expect(index.getByText("Keep",{exact:true})).toBeVisible();
  await expect(index).not.toContainText("Lost title");
  await index.getByRole("checkbox").check();
  await expect(index.getByText("Lost title")).toBeVisible();
  await expect(index.getByRole("link",{name:/Lost title/})).toHaveCount(0);
  await index.getByRole("button",{name:/Edit label.*Lost title/}).click();
  await button(page,"Remove label").click();
  await expect(index.getByText("Lost title")).toHaveCount(0);
  await expect(index.getByText("Keep",{exact:true})).toBeVisible();
  await expect(index.getByText("Different edition",{exact:true})).toBeVisible();
});
